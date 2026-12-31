package dev.jarbor.operations;

import dev.jarbor.shared.Inputs;
import dev.jarbor.infrastructure.BackupData;

import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.configuration.InstanceFiles;
import dev.jarbor.configuration.LocalDatabase;
import java.io.IOException;
import java.net.*;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import java.util.zip.*;
import org.springframework.util.FileSystemUtils;

import static java.nio.charset.StandardCharsets.UTF_8;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/**
 * JDK 21, Jarbor classes and runtime dependencies. Set DEPOT_QA_FIXTURE=1 and an absolute
 * DEPOT_PG_HOME. Run serially with port 55439 available for the production restore routine.
 * All files and PostgreSQL clusters are private temporary fixtures. No server is launched.
 */
public final class FlywayRestore {
    private enum Fault { NONE, WRONG_STORE, NO_ADMIN, BAD_REFERENCE, NO_SETUP }
    private static final String STORE="10000000-0000-0000-0000-000000000001";
    private static final String REPO="10000000-0000-0000-0000-000000000002";
    private static final String BUILD="10000000-0000-0000-0000-000000000003";
    private static final String REV="10000000-0000-0000-0000-000000000004";
    private static final String TIME="2026-03-29 01:00:00+00";
    private static final String FILE="org/example/qa/1/qa-1.jar";
    private static final byte[] BLOB="Jarbor restore QA".getBytes(UTF_8);
    private static final String HASH=hash("sha256",BLOB);
    private static final String OBJECT="objects/"+HASH.substring(0,2)+"/"+HASH;

    private static String hash(String algorithm,byte[] content){
        return HexFormat.of().formatHex(Checksums.digest(algorithm).digest(content));
    }
    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }
    private static String row(String... values){return String.join("\t",values)+"\n";}
    private static void write(ZipOutputStream zip,String path,byte[] bytes)throws IOException{
        zip.putNextEntry(new ZipEntry(path));
        zip.write(bytes);
        zip.closeEntry();
    }

    // Keep these layouts independent of BackupData.tables/entry. A changed COPY contract
    // must not silently change both the reader and its historical fixtures.
    private static BackupArchive.Index fixture(Path path,int format,Fault fault)throws IOException{
        Map<String,String> rows=new LinkedHashMap<>();
        rows.put("depot_setup",row(fault==Fault.NO_SETUP?"qa-other":"repositories"));
        rows.put("accounts",row("tester",fault==Fault.NO_ADMIN?"read":"admin","unused",REV));
        rows.put("repos",row("qa","local","mixed","","","f","t","9","{}","",REPO,"0",REV));
        rows.put("user_groups",row("team","Prüfung","21"));
        rows.put("memberships",row("team","tester"));
        rows.put("permissions",row(REV,"\\N","team","qa","org","read"));
        rows.put("tokens","");
        String size=String.valueOf(BLOB.length);
        String sums=String.join("\t",size,HASH,hash("sha1",BLOB),hash("md5",BLOB),hash("sha512",BLOB),TIME);
        String suffix=format>=3?"-v3":"";
        String properties=format>=3?"\t{\"team\":[\"qa\"]}":"";
        rows.put("artifacts"+suffix,row("qa",FILE,sums,"[]"+properties));
        rows.put("events",row("42",TIME,"tester","UPLOAD","qa",FILE));
        rows.put("deleted_repos","");
        rows.put("trash_batches",row(REV,"qa",FILE,"tester",TIME,"DELETE","f","t"));
        rows.put("trash_files"+suffix,row(REV,FILE,sums+properties));
        rows.put(format>=4?"storage_policy-v4":"storage_policy",
                row("t","30",REV,STORE,"t",TIME,"old"+(format>=4?"\t23":"")));
        rows.put("purged_paths","");
        if(format>=2){
            rows.put("builds",row(BUILD,"demo","1",TIME,"tester"));
            rows.put("build_files",row(BUILD,"1","f","module","qa",REPO,FILE,HASH,size));
            rows.put("build_promotions",row(REV,BUILD,"qa",REPO,"tester",TIME,"1",size));
        }
        if(format>=5){
            rows.put("webhooks",row(REV,"qa","qa","https://example.invalid","", "unused","t"));
            rows.put("webhook_events",row(BUILD,REV,"deploy",FILE,TIME,"{}","sending","1",TIME,REPO,"\\N",""));
        }
        if(format>=6){
            rows.put("release_checks",row(HASH,"1",REV,"{}","","tester",TIME));
            rows.put("release_proofs",row(BUILD,REPO,HASH,fault==Fault.BAD_REFERENCE?STORE:REV,"tester",TIME,"test"));
        }
        UUID id=UUID.randomUUID();
        var hashes=new TreeMap<String,String>();
        rows.put("objects/.depot-store",fault==Fault.WRONG_STORE?REPO:STORE);
        rows.put("connections.key",InstanceFiles.randomToken()+"\n");
        try(var zip=new ZipOutputStream(Files.newOutputStream(path,StandardOpenOption.CREATE_NEW))){
            for(var item:rows.entrySet()){
                String name=item.getKey();
                if(!name.contains("/")&&!name.equals("connections.key"))name="db/"+name+".copy";
                byte[] bytes=item.getValue().getBytes(UTF_8);
                write(zip,name,bytes);
                hashes.put(name,hash("sha256",bytes));
            }
            write(zip,OBJECT,BLOB);
            var manifest=new BackupArchive.Manifest(format,id,2,1,55,hashes);
            write(zip,"manifest.json",Inputs.json.writeValueAsBytes(manifest));
        }
        return new BackupArchive.Index(id,"2026-03-29T01:00:00Z",false,Files.size(path),1,2,Checksums.sha256(path));
    }

    private static String value(Connection db,String sql)throws SQLException{
        try(var stmt=db.createStatement();var rs=stmt.executeQuery(sql)){
            check(rs.next(),"Missing result row");
            return rs.getString(1);
        }
    }

    private static void expect(Connection db,String sql,String expected)throws SQLException{
        String actual=value(db,sql);
        check(expected.equals(actual),sql+" expected "+expected+", got "+actual);
    }
    private static void verify(Connection db,Path data,int format)throws Exception{
        expect(db,"select string_agg(version,',' order by installed_rank) from flyway_schema_history where success and type='SQL'","1,2");
        expect(db,"select count(*) from flyway_schema_history where not success","0");
        expect(db,"select count(*) from depot_setup where step='repositories'","1");
        expect(db,"select count(*) from pom_worker where not paused","1");
        expect(db,"select count(*) from retrievals","0");
        expect(db,"select to_regclass('artifacts_maven') is not null","t");
        expect(db,"select string_agg(key,',') from repos","qa");
        expect(db,"select count(*) from accounts where username='tester' and role='admin'","1");
        expect(db,"select count(*) from memberships join permissions using(group_name) where memberships.username='tester'","1");
        expect(db,"select description from user_groups where name='team'","Prüfung");
        expect(db,"insert into user_groups(name,description) values('second','') returning revision","56");
        expect(db,"insert into events(actor,action,repo,path) values('tester','QA','qa','') returning id","43");
        String marker=Files.readString(data.resolve("objects/.depot-store"));
        check(!STORE.equals(marker),"Store ID reused");
        expect(db,"select store_id from storage_policy where bound and days=0 and last_run is null and last_result=''",marker);
        expect(db,"select orphan_days from storage_policy",format>=4?"23":"7");
        check(HASH.equals(Checksums.sha256(data.resolve(OBJECT))),"Shared object changed");
        for(String table:List.of("artifacts","trash_files")){
            expect(db,"select sha256 from "+table+" where property_revision is not null",HASH);
            expect(db,"select properties = '"+(format>=3?"{\"team\":[\"qa\"]}":"{}")+"'::jsonb from "+table,"t");
        }
        expect(db,"select count(*) from builds b join build_files f on b.id=f.build_id join build_promotions p on b.id=p.build_id",format>=2?"1":"0");
        expect(db,"select count(*) from webhooks",format>=5?"1":"0");
        expect(db,"select count(*) from webhooks where enabled","0");
        expect(db,"select count(*) from webhook_events where state='pending' and lease is null and due is not null",format>=5?"1":"0");
        expect(db,"select count(*) from release_proofs join release_checks using(revision,sha256)",format>=6?"1":"0");
    }
    private static void test(Path tmp,int format,Fault fault)throws Exception{
        var data=InstanceFiles.createPrivate(tmp.resolve("jarbor-restore-"+UUID.randomUUID()),true);
        var pid=data.resolve("postgres/postmaster.pid");
        try{
            Path file=data.resolve("source.zip");
            var index=fixture(file,format,fault);
            try(var archive=new ZipFile(file.toFile())){
                var manifest=BackupArchive.check(archive,index,data);
                try{
                    BackupData.restore(data,archive,manifest);
                    check(fault==Fault.NONE,"Unexpected restore success: "+fault);
                }catch(IOException e){
                    if(fault==Fault.NO_SETUP){
                        check(e.getMessage().contains("Einrichtung der Repositories"),e.toString());
                    }else{
                        if(fault!=Fault.WRONG_STORE&&fault!=Fault.NO_ADMIN)throw e;
                        check(e.getMessage().contains("Datenbankzuordnung")||e.getMessage().contains("Administratorkonto"),e.toString());
                    }
                }catch(SQLException e){
                    if(fault!=Fault.BAD_REFERENCE||!"23503".equals(e.getSQLState()))throw e;
                }
            }
            check(Files.notExists(pid,NOFOLLOW_LINKS),"Restore did not stop PostgreSQL");
            int port;
            try(var socket=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"))){port=socket.getLocalPort();}
            var local=new LocalDatabase(data);
            try{
                String password=local.start(port,false);
                try(var db=DriverManager.getConnection("jdbc:postgresql://127.0.0.1:"+port+"/postgres","depot",password)){
                    check(Files.isSameFile(data.resolve("postgres"),Path.of(value(db,"show data_directory"))),"Wrong QA database");
                    if(fault==Fault.NONE && format==6 && db.getMetaData().getDatabaseMajorVersion()==17)
                        dev.jarbor.infrastructure.database.DatabaseMigrations.verifyUpdate(data,port,password);
                    if(fault==Fault.NONE)verify(db,data,format);
                    else expect(db,"select count(*) from accounts where username='tester'","0");
                }
            }finally{local.close();}
            System.out.println("Restore format "+format+" / "+fault+" OK");
        }finally{
            if(!Files.notExists(pid,NOFOLLOW_LINKS)||!data.getParent().equals(tmp)||!data.toRealPath().equals(data))
                throw new IllegalStateException("Review private QA cluster before removal: "+data);
            FileSystemUtils.deleteRecursively(data);
        }
    }
    public static void main(String[] args)throws Exception{
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE"))||args.length!=0)
            throw new IllegalStateException("DEPOT_QA_FIXTURE=1 required, no database arguments accepted");
        String home=System.getenv("DEPOT_PG_HOME");
        if(home==null||!Path.of(home).isAbsolute()||!Files.isDirectory(Path.of(home,"bin")))
            throw new IllegalStateException("Absolute DEPOT_PG_HOME required");
        var tmp=Path.of(System.getProperty("java.io.tmpdir")).toRealPath();
        for(int format=1;format<=6;format++)test(tmp,format,Fault.NONE);
        for(var fault:Fault.values())if(fault!=Fault.NONE)test(tmp,6,fault);
    }
}
