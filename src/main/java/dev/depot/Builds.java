package dev.depot;

import com.fasterxml.jackson.annotation.JsonIgnore;
import java.io.*;
import java.nio.file.*;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

@Service
class Builds {
    record Summary(UUID id,String name,String number,Instant created,String actor,long artifacts,long dependencies,
                   long bytes,long promotions){}
    record File(String module,String repo,String path,String sha256,long size,String state,@JsonIgnore UUID instance){}
    record Promotion(String targetRepo,String actor,Instant created,int count,long bytes){}
    record Detail(Summary build,List<File> artifacts,List<File> dependencies,List<Promotion> promotions,boolean promotable){}
    record Page(long total,List<Summary> items){}
    private final Catalog c;
    private final Storage store;
    Builds(Catalog c,Storage store){this.c=c;this.store=store;}

    static void conflict(boolean bad,String message){
        if(bad) throw new ResponseStatusException(CONFLICT,message);
    }
    static void allow(boolean permitted){
        if(!permitted) throw new ResponseStatusException(FORBIDDEN,"Erforderliche Berechtigung fehlt.");
    }
    static ResponseStatusException missing(){
        return new ResponseStatusException(NOT_FOUND,"Build nicht gefunden.");
    }
    Access.User lock(Access.User user){
        c.db.execute("lock table accounts in share mode");
        return user.refresh(c.db);
    }

    // Test every historic reference before counting or paging. A reused key is not the same repository.
    String visible(Access.User user,List<Object> args){
        if(user.role().equals("admin")) return "true";
        return """
                not exists(select 1 from build_files f left join repos r on r.key=f.repo
                  where f.build_id=b.id and (f.instance_id is distinct from r.instance_id or not (
                """+c.visible(null,args,user.rights())+")))";
    }
    private String targets(Access.User user,List<Object> args){
        if(user.role().equals("admin")) return "true";
        return """
                exists(select 1 from repos r where r.key=p.target and r.instance_id=p.instance_id)
                and not exists(select 1 from (select p.target as repo,f.path from build_files f
                  where f.build_id=p.build_id and not f.dependency) paths where not (
                """+c.visible(null,args,user.rights())+"))";
    }
    private static final String SUMMARY="""
            select b.*,x.outputs,x.inputs,x.bytes,(select count(*) from build_promotions p where p.build_id=b.id and
            """;
    private static final String TOTALS="""
             ) as promotions from builds b join lateral (
                select count(*) filter(where not dependency) outputs,count(*) filter(where dependency) inputs,
                sum(size) filter(where not dependency) bytes from build_files where build_id=b.id
             ) x on true where
            """;
    private static Summary summary(ResultSet r,int i) throws SQLException {
        return new Summary(r.getObject("id",UUID.class),r.getString("name"),r.getString("number"),
                r.getTimestamp("created").toInstant(),r.getString("actor"),r.getLong("outputs"),r.getLong("inputs"),
                r.getLong("bytes"),r.getLong("promotions"));
    }
    Page list(Access.User user,String q,String name,int offset,int limit){
        require(offset>=0 && limit>0 && limit<=200 && q.length()<=512 && name.length()<=128,"Ungültiger Suchbereich.");
        var args=new ArrayList<Object>();
        String condition=visible(user,args);
        if(!name.isEmpty()){condition+=" and b.name=?";args.add(name);}
        if(!q.isBlank()){
            condition+="""
                     and (strpos(lower(b.name||' '||b.number),?)>0 or exists(
                       select 1 from build_files f where f.build_id=b.id
                       and strpos(lower(f.module||' '||f.repo||'/'||f.path||' '||f.sha256),?)>0))
                    """;
            args.add(q.strip().toLowerCase(Locale.ROOT));
            args.add(args.getLast());
        }
        long total=c.db.queryForObject("select count(*) from builds b where "+condition,Long.class,args.toArray());
        var params=new ArrayList<Object>();
        String sql=SUMMARY+targets(user,params)+TOTALS+condition+" order by b.created desc,b.id limit ? offset ?";
        params.addAll(args);params.add(limit);params.add(offset);
        return new Page(total,c.db.query(sql,Builds::summary,params.toArray()));
    }

    static Promotion promotion(ResultSet r,int i) throws SQLException {
        return new Promotion(r.getString("target"),r.getString("actor"),r.getTimestamp("created").toInstant(),
                r.getInt("files"),r.getLong("bytes"));
    }
    Detail detail(Access.User user,UUID id){
        var params=new ArrayList<Object>();
        String sql=SUMMARY+targets(user,params)+TOTALS+visible(user,params)+" and b.id=?";
        params.add(id);
        var build=c.db.query(sql,Builds::summary,params.toArray()).stream().findFirst().orElseThrow(Builds::missing);
        var outputs=new ArrayList<File>();
        var dependencies=new ArrayList<File>();
        c.db.query("""
                select f.*,a.sha256 current_hash,a.size current_size,r.enabled,r.instance_id current_instance
                from build_files f left join repos r on r.key=f.repo
                left join artifacts a on a.repo=f.repo and a.path=f.path
                where f.build_id=? order by position
                """,r->{
            UUID instance=r.getObject("instance_id",UUID.class);
            String hash=r.getString("sha256"),current=r.getString("current_hash");
            long size=r.getLong("size");
            String state="missing";
            if(current!=null && instance.equals(r.getObject("current_instance")) && r.getBoolean("enabled")){
                if(!hash.equals(current) || size!=r.getLong("current_size")) state="changed";
                else if(present(current,size)) state="available";
            }
            var file=new File(r.getString("module"),r.getString("repo"),r.getString("path"),hash,size,state,instance);
            (r.getBoolean("dependency")?dependencies:outputs).add(file);
        },id);
        params.clear();
        params.add(id);
        var promotions=c.db.query("select * from build_promotions p where p.build_id=? and "+targets(user,params)+
                " order by p.created desc,p.id",Builds::promotion,params.toArray());
        boolean promotable=!outputs.isEmpty() && outputs.stream().allMatch(f->
                f.state.equals("available") && !Storage.snapshot(f.path));
        return new Detail(build,outputs,dependencies,promotions,promotable);
    }

    record Link(UUID id,String name,String number,String role){}
    List<Link> links(Access.User user,Catalog.Repo source,Storage.Item item){
        var args=new ArrayList<Object>(List.of(source.key(),source.instanceId(),item.path(),item.sha256(),item.size(),
                source.key(),source.instanceId(),item.path(),item.sha256(),item.size()));
        String sql="""
                with refs as (
                  select f.build_id, case when f.dependency then 'dependency' else 'output' end as role
                  from build_files f where f.repo=? and f.instance_id=? and f.path=? and f.sha256=? and f.size=?
                  union
                  select p.build_id,'promotion' from build_promotions p join build_files f on f.build_id=p.build_id
                  where p.target=? and p.instance_id=? and f.path=? and f.sha256=? and f.size=? and not f.dependency and
                """+targets(user,args)+"""
                ) select b.id,b.name,b.number,refs.role from refs join builds b on b.id=refs.build_id where
                """+visible(user,args)+" order by b.created desc,b.id,refs.role limit 10";
        return c.db.query(sql,(r,i)->new Link(r.getObject(1,UUID.class),r.getString(2),r.getString(3),r.getString(4)),args.toArray());
    }

    private boolean present(String sha,long size){
        var path=store.root().resolve(sha.substring(0,2)).resolve(sha);
        try{
            return Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS) && Files.size(path)==size && Files.isReadable(path);
        }catch(IOException e){return false;}
    }

    Detail publish(Access.User user,BuildReport report){
        allow(!user.role().equals("read"));
        var repos=new TreeMap<String,Catalog.Repo>();
        for(var ref:report.files()){
            if(!ref.dependency()) user.checkPut(ref.repo(),ref.path());
            allow(user.rights().read(ref.repo(),ref.path()));
            repos.computeIfAbsent(ref.repo(),c::get);
        }
        for(var repo:repos.values()){
            require(!repo.virtual(),"Bitte das physische Repository angeben.");
            repo.checkEnabled();
            c.guard(repo,true);
        }
        var id=UUID.randomUUID();
        int inserted=c.db.update("insert into builds(id,name,number,actor) values(?,?,?,?) on conflict do nothing",
                id,report.name(),report.number(),user.name());
        conflict(inserted!=1,"Build-Name und Nummer sind bereits vergeben.");
        int pos=0;
        for(var ref:report.files()){
            var repo=repos.get(ref.repo());
            require(ref.dependency() || repo.local(),"Build-Ausgaben müssen lokal gespeichert sein.");
            allow(repo.options().accepts(ref.path()) && !(repo.remote() && c.internal(ref.path())));
            var item=store.find(ref.repo(),ref.path());
            conflict(item==null || !ref.sha256().equals(item.sha256()) || !present(item.sha256(),item.size()),
                    "Datei fehlt oder SHA-256 stimmt nicht überein. "+ref.path());
            c.db.update("""
                    insert into build_files(build_id,position,dependency,module,repo,instance_id,path,sha256,size)
                    values(?,?,?,?,?,?,?,?,?)
                    """,id,pos++,ref.dependency(),ref.module(),ref.repo(),repo.instanceId(),ref.path(),item.sha256(),item.size());
        }
        c.log(user.name(),"PUBLISH_BUILD","",report.name()+"/"+report.number());
        return detail(user,id);
    }
}
