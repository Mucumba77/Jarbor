package dev.depot;

import com.fasterxml.jackson.annotation.*;
import com.fasterxml.jackson.databind.*;
import java.net.URI;
import java.sql.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
class Catalog {
    record Repo(String key,String type,String policy,String url,List<String> members,boolean offline,long count,long bytes,
                boolean enabled,long revision,@JsonUnwrapped RepoOptions options,
                @JsonIgnore String credential,@JsonIgnore UUID instanceId) {
        @JsonProperty("hasSecret") boolean hasSecret(){return !credential.isEmpty();}
        String context(){return String.join("\n",key,url,options.auth(),options.username());}
        Repo publicView(Rights rights,long visibleCount,long visibleBytes){
            return new Repo(key,type,policy,url,members.stream().filter(rights::visible).toList(),offline,
                    visibleCount,visibleBytes,enabled,revision,options.publicView(),"",instanceId);
        }
        void checkEnabled(){
            if(!enabled) throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Repository ist deaktiviert");
        }
        boolean local(){return type.equals("local");}
        boolean remote(){return type.equals("remote");}
        boolean virtual(){return type.equals("virtual");}
    }
    final JdbcTemplate db;
    final Connections connections;
    static final ObjectMapper json=new ObjectMapper();
    final List<String> hosts,groups;
    Catalog(JdbcTemplate db,@Value("${depot.hosts}") List<String> hosts,@Value("${depot.private}") List<String> groups,Connections connections){
        this.connections=connections;
        this.db=db;
        this.hosts=hosts;
        this.groups=groups;
        if(groups.isEmpty() || groups.stream().anyMatch(g->!g.matches("[a-zA-Z0-9_-]+([.][a-zA-Z0-9_-]+)*")))
            throw new IllegalArgumentException("DEPOT_PRIVATE_GROUPS");
    }
    static void require(boolean valid,String message){
        if(!valid) throw new ResponseStatusException(BAD_REQUEST,message);
    }
    static String safePath(String path){
        require(path!=null && !path.isEmpty() && path.length()<=1500,"Ungültige Pfadlänge");
        for(String part:path.split("/",-1))
            require(part.matches("[a-zA-Z0-9_+@.~\\-]+") && !part.equals(".") && !part.equals(".."),"Ungültiger Pfad");
        return path;
    }
    boolean internal(String path){
        return groups.stream().map(g->g.replace('.','/')).anyMatch(g->path.startsWith(g+"/")||path.equals(g));
    }
    private static Repo row(ResultSet r,int i) throws SQLException {
        RepoOptions options;
        try {
            options=RepoOptions.parse(json.readTree(r.getString("settings")),r.getString("type").equals("remote"));
        } catch(com.fasterxml.jackson.core.JsonProcessingException e){throw new SQLException("Konfiguration unlesbar",e);}
        return new Repo(r.getString("key"),r.getString("type"),r.getString("policy"),
                r.getString("url"),r.getString("members").isEmpty()?List.of():List.of(r.getString("members").split(",")),
                r.getBoolean("offline"),r.getLong("n"),r.getLong("bytes"),r.getBoolean("enabled"),
                r.getLong("revision"),options,r.getString("credential"),r.getObject("instance_id",UUID.class));
    }
    private static final String SIMPLE="select *,0 as n,0 as bytes from repos ";
    private static final String COUNTS="""
            select r.*,count(a.path) as n,coalesce(sum(a.size),0) as bytes
            from repos r left join artifacts a on a.repo=r.key
            """;
    List<Repo> list(boolean counts){
        return db.query(counts?COUNTS+" group by r.key order by r.key":SIMPLE+"order by key",Catalog::row);
    }
    // The local routing simulation needs neither remote endpoints nor credentials.
    List<Repo> routes(){
        return db.query("""
                select key,type,policy,members,offline,enabled,revision,instance_id,
                       '' as url,'' as credential,0 as n,0 as bytes,
                       settings - 'username' - 'auth' - 'proxy' - 'certificate' as settings
                from repos order by key
                """,Catalog::row);
    }
    Repo get(String key){return get(key,false);}
    Repo get(String key,boolean counts){
        return db.query(counts?COUNTS+" where r.key=? group by r.key":SIMPLE+"where key=?",Catalog::row,key)
                .stream().findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Repository nicht gefunden"));
    }
    // Hold until the token or object is committed, including across delete/recreate.
    void guard(Repo repo,boolean exclusive){
        if(db.queryForList("select key from repos where key=? and instance_id=? and revision=? for "+
                (exclusive?"update":"share"),String.class,repo.key,repo.instanceId,repo.revision).isEmpty())
            throw new ResponseStatusException(CONFLICT,"Repository wurde geändert. Bitte neu laden.");
    }
    private static String prefixes(List<String> groups,List<Object> args) {
        var clauses=new StringJoiner(" or ","(",")");
        for(String g:groups){
            String path=g.replace('.','/');
            clauses.add("path=? or starts_with(path,?)");
            args.add(path);
            args.add(path+"/");
        }
        return clauses.toString();
    }
    private static String rules(RepoOptions opts,List<Object> args){
        return (opts.includes().isEmpty()?"":" and "+prefixes(opts.includes(),args))+
                (opts.excludes().isEmpty()?"":" and not "+prefixes(opts.excludes(),args));
    }
    List<Repo> inventory(Rights rights,boolean admin){
        if(admin) return list(true);
        var args=new ArrayList<Object>();
        var totals=new HashMap<String,long[]>();
        db.query("select repo,count(*),sum(size) from artifacts where "+visible(null,args,rights)+" group by repo",
                r->{totals.put(r.getString(1),new long[]{r.getLong(2),r.getLong(3)});},args.toArray());
        return list(false).stream().filter(r->rights.visible(r.key)).map(r->{
            var count=totals.getOrDefault(r.key,new long[2]);
            return r.publicView(rights,count[0],count[1]);
        }).toList();
    }

    String visible(Repo target,List<Object> args,Rights rights){
        if(target!=null){
            rights.requireVisible(target.key);
            target.checkEnabled();
        }
        var clauses=new StringJoiner(" or ","("," )").setEmptyValue("false");
        for(Repo repo:target!=null && !target.virtual()?List.of(target):list(false)){
            if(!rights.visible(repo.key) || !repo.enabled || repo.virtual() || (target!=null && target.virtual() && !target.members.contains(repo.key))) continue;
            args.add(repo.key);
            clauses.add("(repo=?"+rights.sql(repo.key,args)+rules(repo.options,args)+(repo.remote()?" and not "+prefixes(groups,args):"")+")");
        }
        return clauses.toString()+(target!=null && target.virtual()?rights.sql(target.key,args)+rules(target.options,args):"");
    }
    URI endpoint(String url){
        URI uri;
        try { uri=URI.create(url); } catch (RuntimeException e) { throw new ResponseStatusException(BAD_REQUEST,"Ungültige URL"); }
        require("https".equals(uri.getScheme()) && uri.getHost()!=null && url.length()<=2048 &&
                (hosts.contains(uri.getRawAuthority()) || (uri.getPort()==443 && hosts.contains(uri.getHost()))) &&
                uri.getRawUserInfo()==null && uri.getRawFragment()==null && uri.getRawQuery()==null &&
                uri.getPort()<=65535 && uri.getPort()!=0 && uri.getRawPath().matches("[a-zA-Z0-9_+@.~/\\-]*") &&
                !Arrays.asList(uri.getPath().split("/")).contains("..") && uri.normalize().equals(uri),
                "Nur freigegebene HTTPS-Quellen ohne Zugangsdaten sind zulässig");
        return uri;
    }
    void log(String actor,String action,String repo,String path){
        db.update("insert into events(actor,action,repo,path) values(?,?,?,?)",actor,action,repo,path);
    }
}
