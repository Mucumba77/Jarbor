package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Builds.conflict;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/builds/{id}")
class ReleaseChecks {
    record Finding(String id,String severity){}
    record Report(String scanner,String scannedAt,List<String> licenses,List<Finding> vulnerabilities){}
    record Check(String repo,String path,String sha256,String revision,String blockReason,Report report,String status,String reason){}
    record Result(List<String> targets,int maxAgeDays,List<String> deniedLicenses,String status,List<Check> files){}
    record Evidence(long generation,String revision,String blockReason,Report report){}
    private static final List<String> STATES=List.of("blocked","expired","missing","passed");
    private static final String LICENSE="[a-zA-Z0-9][a-zA-Z0-9.+-]{0,99}";
    private final Catalog c;
    private final Builds builds;
    private final List<String> targets,denied;
    private final int days;

    ReleaseChecks(Catalog c,Builds builds,@Value("${depot.release-repos}") List<String> targets,
                  @Value("${depot.denied-licenses}") List<String> denied,@Value("${depot.scan-days}") int days){
        this.c=c;
        this.builds=builds;
        this.days=days;
        this.targets=targets.stream().map(String::strip).filter(s->!s.isEmpty()).distinct().sorted().toList();
        this.denied=denied.stream().map(String::strip).filter(s->!s.isEmpty()).distinct().sorted().toList();
        validatePolicy(this.targets,this.denied,days);
    }
    static void validatePolicy(List<String> targets,List<String> denied,int days){
        if(days<1 || days>365 || targets.stream().anyMatch(s->!s.matches("[a-z][a-z0-9-]{0,62}"))
                || denied.stream().anyMatch(s->!s.matches(LICENSE)))
            throw new IllegalArgumentException("DEPOT_RELEASE_REPOS, DEPOT_SCAN_DAYS und DEPOT_DENIED_LICENSES prüfen.");
    }

    boolean protectedTarget(String key){return targets.contains(key);}
    void requireDirectWrite(String key){
        if(protectedTarget(key))throw new ResponseStatusException(FORBIDDEN,"Geschütztes Ziel. Bitte über Builds freigeben.");
    }

    private static String text(JsonNode node,String field){
        require(node.path(field).isTextual(),"Textfeld fehlt oder ist ungültig.");
        return node.path(field).textValue();
    }
    static Report parse(JsonNode node){
        String scanner=text(node,"scanner").strip(),stamp=text(node,"scannedAt");
        require(node.size()==4 && scanner.matches("[^\\p{Cntrl}]{1,80}"),"Scannername oder Berichtsformat prüfen.");
        try{
            Instant time=Instant.parse(stamp);
            require(!time.isAfter(Instant.now().plusSeconds(60)) && !time.isBefore(Instant.EPOCH),
                    "Prüfzeitpunkt liegt außerhalb des erlaubten Zeitraums.");
            stamp=time.toString();
        }catch(DateTimeException e){throw new ResponseStatusException(BAD_REQUEST,"Prüfzeitpunkt mit Zeitzone angeben.");}
        var licenses=new LinkedHashSet<String>();
        var ids=new HashSet<String>();
        var findings=new ArrayList<Finding>();
        var list=node.path("licenses");
        require(list.isArray() && list.size()<=100,"Bis zu 100 Lizenzkennungen angeben.");
        for(var value:list)require(value.isTextual() && value.textValue().matches(LICENSE) && licenses.add(value.textValue()),
                "Einzelne, eindeutige Lizenzkennungen angeben.");
        list=node.path("vulnerabilities");
        require(list.isArray() && list.size()<=1000,"Bis zu 1.000 Befunde angeben.");
        for(var value:list){
            String id=text(value,"id"),severity=text(value,"severity");
            require(value.size()==2 && id.matches("[!-~]{1,128}") && ids.add(id) &&
                    Set.of("low","medium","high","critical","unknown").contains(severity),"Befund-ID oder Schweregrad prüfen.");
            findings.add(new Finding(id,severity));
        }
        return new Report(scanner,stamp,List.copyOf(licenses),List.copyOf(findings));
    }

    private static final Evidence NONE=new Evidence(0,"missing","",null);
    private Map<String,Evidence> latest(UUID build){
        var result=new HashMap<String,Evidence>();
        c.db.query("""
                select f.sha256,x.* from (select distinct sha256 from build_files where build_id=? and not dependency) f
                join lateral (select generation,revision,block_reason,report from release_checks
                    where sha256=f.sha256 order by generation desc limit 1) x on true
                """,r->{
            try{
                String data=r.getString("report");
                result.put(r.getString("sha256"),new Evidence(r.getLong("generation"),r.getString("revision"),
                        r.getString("block_reason"),data==null?null:Catalog.json.readValue(data,Report.class)));
            }catch(IOException ex){throw new IllegalStateException("Prüfbericht nicht lesbar.",ex);}
        },build);
        return result;
    }

    Check evaluate(Builds.File file,Evidence evidence,Instant now){
        var report=evidence.report();
        String status="blocked",reason;
        if(!evidence.blockReason().isEmpty())reason="Manuelle Sperre";
        else if(report==null){status="missing";reason="Kein Prüfbericht";}
        else if(!Instant.parse(report.scannedAt()).plus(Duration.ofDays(days)).isAfter(now)){
            status="expired";reason="Prüfbericht abgelaufen";
        }else if(report.vulnerabilities().stream().anyMatch(f->!Set.of("medium","low").contains(f.severity())))
            reason="Hoher, kritischer oder unbekannter Schweregrad";
        else if(report.licenses().isEmpty() || report.licenses().stream().anyMatch(s->
                Set.of("NONE","NOASSERTION","UNKNOWN").contains(s.toUpperCase(Locale.ROOT))))
            reason="Lizenz ungeklärt";
        else if(report.licenses().stream().anyMatch(s->denied.stream().anyMatch(s::equalsIgnoreCase)))
            reason="Gesperrte Lizenz";
        else {status="passed";reason="Prüfung bestanden";}
        return new Check(file.repo(),file.path(),file.sha256(),evidence.revision(),evidence.blockReason(),report,status,reason);
    }

    private List<Check> checks(Builds.Detail detail){
        var latest=latest(detail.build().id());
        Instant now=Instant.now();
        return detail.artifacts().stream().map(f->evaluate(f,latest.getOrDefault(f.sha256(),NONE),now)).toList();
    }
    private Result result(Access.User user,Builds.Detail detail){
        var files=checks(detail);
        var visible=c.list(false).stream().filter(r->r.local() && r.enabled() && protectedTarget(r.key()) &&
                user.rights().visible(r.key())).map(Catalog.Repo::key).toList();
        String status=files.stream().map(Check::status).min(Comparator.comparingInt(STATES::indexOf)).orElseThrow();
        return new Result(visible,days,denied,status,files);
    }
    @GetMapping("/checks")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Result list(@RequestAttribute Access.User user,@PathVariable UUID id){
        return result(user,builds.detail(user,id));
    }

    @PostMapping(value="/checks",consumes="application/json")
    @Transactional(rollbackFor=IOException.class)
    Result scan(@RequestAttribute Access.User user,@PathVariable UUID id,HttpServletRequest request) throws IOException {
        return update(user,id,request,true);
    }
    @PostMapping(value="/decision",consumes="application/json")
    @Transactional(rollbackFor=IOException.class)
    Result decide(@RequestAttribute Access.User user,@PathVariable UUID id,HttpServletRequest request) throws IOException {
        return update(user,id,request,false);
    }

    private Result update(Access.User user,UUID id,HttpServletRequest req,boolean scan) throws IOException {
        user.admin();
        JsonNode node=JsonInput.body(req);
        String hash=BuildReport.sha(node),revision=text(node,"revision");
        require(node.size()==3,"Nur Prüfsumme, Revision und Bericht oder Sperrgrund angeben.");
        Report next=scan?parse(node.path("report")):null;
        String reason=scan?"":text(node,"blockReason");
        require(reason.matches("[^\\p{Cntrl}]{0,240}") && (reason.isEmpty() || !reason.isBlank()),"Sperrgrund prüfen.");
        user.lockAdmin(c.db);
        var detail=builds.detail(user,id);
        require(detail.artifacts().stream().anyMatch(f->f.sha256().equals(hash)),"Keine Ausgabe dieses Builds mit dieser SHA-256.");
        // Serialize append-only revisions, including the first report for a hash.
        c.db.execute("lock table release_checks in share row exclusive mode");
        var old=latest(id).getOrDefault(hash,NONE);
        conflict(!old.revision().equals(revision),"Prüfstand geändert. Bitte neu laden.");
        if(scan){
            conflict(old.report()!=null && Instant.parse(next.scannedAt()).isBefore(Instant.parse(old.report().scannedAt())),
                    "Es liegt bereits ein neuerer Prüfbericht vor.");
            reason=old.blockReason();
        }else next=old.report();
        c.db.update("""
                insert into release_checks(sha256,generation,revision,report,block_reason,actor)
                values(?,?,gen_random_uuid(),?,?,?)
                """,hash,old.generation()+1,next==null?null:Catalog.json.writeValueAsString(next),reason,user.name());
        c.log(user.name(),scan?"SCAN_BUILD":reason.isEmpty()?"UNBLOCK_RELEASE":"BLOCK_RELEASE","",id+"/"+hash);
        return result(user,detail);
    }

    String policy(){return "1|"+days+"|"+String.join(",",denied);}
    List<Check> approve(Builds.Detail detail,boolean applying){
        if(applying)c.db.execute("lock table release_checks in share mode");
        var files=checks(detail);
        for(var file:files)conflict(!file.status().equals("passed"),file.reason()+". "+file.path());
        return files;
    }

    void recordProof(UUID build,Catalog.Repo target,String actor,List<Check> checks){
        var seen=new HashSet<String>();
        for(var file:checks){
            if(!seen.add(file.sha256()))continue;
            conflict(!Instant.parse(file.report().scannedAt()).plus(Duration.ofDays(days)).isAfter(Instant.now()),
                    "Prüfbericht während der Freigabe abgelaufen.");
            c.db.update("""
                    insert into release_proofs(build_id,target_instance,sha256,revision,actor,policy) values(?,?,?,?,?,?)
                    """,build,target.instanceId(),file.sha256(),UUID.fromString(file.revision()),actor,policy());
        }
    }
}
