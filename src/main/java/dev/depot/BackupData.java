package dev.depot;

import java.io.*;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import java.util.zip.ZipFile;
import org.postgresql.PGConnection;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

/** Logical formats 1 (legacy), 2 (builds), 3 (properties), 4 (orphan policy), 5 (webhooks), 6 (release checks and proofs). Never execute SQL from an archive. */
final class BackupData {
    static final List<String> TABLES=List.of(
        "depot_setup(step)",
        "accounts(username,role,password_hash,revision)",
        "repos(key,type,policy,url,members,offline,enabled,revision,settings,credential,instance_id,quota_bytes,quota_revision)",
        "user_groups(name,description,revision)",
        "memberships(group_name,username)",
        "permissions(id,username,group_name,repo,prefix,level)",
        "tokens(id,name,role,repo,prefix,digest,expires,owner)",
        "artifacts(repo,path,size,sha256,sha1,md5,sha512,created,submitted_hashes)",
        "events(id,time,actor,action,repo,path)",
        "deleted_repos(key,revision)",
        "trash_batches(id,repo,path,actor,deleted,action,whole,indexed)",
        "trash_files(batch,path,size,sha256,sha1,md5,sha512,created)",
        "storage_policy(singleton,days,revision,store_id,bound,last_run,last_result)",
        "purged_paths(repo,path,release_hash)"
    );
    static final List<String> BUILDS=java.util.stream.Stream.concat(TABLES.stream(),java.util.stream.Stream.of(
        "builds(id,name,number,created,actor)",
        "build_files(build_id,position,dependency,module,repo,instance_id,path,sha256,size)",
        "build_promotions(id,build_id,target,instance_id,actor,created,files,bytes)"
    )).toList();
    static final List<String> PROPERTIES=BUILDS.stream().map(table->switch(name(table)){
        case "artifacts","trash_files" -> table.replace(")",",properties)");
        default -> table;
    }).toList();
    static final List<String> ORPHAN_POLICY=PROPERTIES.stream().map(table->
            name(table).equals("storage_policy")?table.replace(")",",orphan_days)"):table).toList();
    static final List<String> HOOKS=java.util.stream.Stream.concat(ORPHAN_POLICY.stream(),java.util.stream.Stream.of(
        "webhooks(id,name,repo,url,certificate,credential,enabled)",
        "webhook_events(id,hook,kind,path,created,payload,state,attempts,due,lease,status,error)"
    )).toList();
    static final List<String> CURRENT=java.util.stream.Stream.concat(HOOKS.stream(),java.util.stream.Stream.of(
        "release_checks(sha256,generation,revision,report,block_reason,actor,recorded)",
        "release_proofs(build_id,target_instance,sha256,revision,actor,created,policy)"
    )).toList();
    static List<String> tables(int format){
        return switch(format){
            case 1 -> TABLES;
            case 2 -> BUILDS;
            case 3 -> PROPERTIES;
            case 4 -> ORPHAN_POLICY;
            case 5 -> HOOKS;
            case 6 -> CURRENT;
            default -> throw new IllegalArgumentException("Unbekanntes Sicherungsformat");
        };
    }
    static String name(String table){return table.substring(0,table.indexOf('('));}
    static String entry(String table){
        String version=table.endsWith(",properties)")?"-v3":table.endsWith(",orphan_days)")?"-v4":"";
        return "db/"+name(table)+version+".copy";
    }
    private static final String FORMAT=" with (format text, encoding 'UTF8')";

    static void format(Connection con) throws SQLException {
        try(var sql=con.createStatement()){
            sql.execute("set local datestyle='ISO, YMD'");
            sql.execute("set local time zone 'UTC'");
        }
    }

    static long export(Connection con,String table,OutputStream out) throws SQLException,IOException {
        return con.unwrap(PGConnection.class).getCopyAPI().copyOut("copy "+table+" to stdout"+FORMAT,out);
    }
    static String value(Connection con,String sql) throws SQLException {
        try(var stmt=con.createStatement();var rs=stmt.executeQuery(sql)){
            if(!rs.next()) throw new SQLException("Unvollständiger Datenbestand");
            return rs.getString(1);
        }
    }
    static Map<String,Long> objects(Connection con) throws SQLException,IOException {
        var result=new LinkedHashMap<String,Long>();
        try(var stmt=con.createStatement()){
            stmt.setFetchSize(1000);
            try(var rs=stmt.executeQuery("select sha256,size from artifacts union select sha256,size from trash_files")){
                while(rs.next()){
                    String hash=rs.getString(1);
                    if(!hash.matches("[0-9a-f]{64}") || rs.getLong(2)<0 || result.put(hash,rs.getLong(2))!=null)
                        throw new IOException("Inkonsistente Objektdaten");
                }
            }
        }
        return result;
    }

    static void restore(Path data,ZipFile archive,BackupArchive.Manifest manifest) throws Exception {
        var db=new LocalDatabase(data);
        try{
            int port=55439;
            String password=db.start(port,false);
            try(var con=DriverManager.getConnection("jdbc:postgresql://127.0.0.1:"+port+"/postgres","depot",password);
                var sql=con.createStatement()){
                con.setAutoCommit(false);
                format(con);
                if(!Files.isSameFile(data.resolve("postgres"),Path.of(value(con,"show data_directory"))))
                    throw new IOException("Falsches Datenbankziel");
                ScriptUtils.executeSqlScript(con,new ClassPathResource("schema.sql"));
                sql.execute("truncate "+String.join(",",CURRENT.stream().map(BackupData::name).toList()));
                var copy=con.unwrap(PGConnection.class).getCopyAPI();
                long files=0;
                for(String table:tables(manifest.format())){
                    try(var input=archive.getInputStream(archive.getEntry(entry(table)))){
                        long rows=copy.copyIn("copy "+table+" from stdin"+FORMAT,input);
                        if(name(table).equals("artifacts") || name(table).equals("trash_files")) files+=rows;
                    }
                }
                // A restored copy must never notify a production pipeline on first start.
                sql.execute("update webhooks set enabled=false");
                sql.execute("update webhook_events set state='pending',due=now(),lease=null where state='sending'");
                String id=value(con,"select store_id from storage_policy where bound");
                if(!id.equals(Files.readString(data.resolve("objects/.depot-store"))) ||
                        !value(con,"select exists(select 1 from accounts where role='admin')").equals("t"))
                    throw new IOException("Datenbankzuordnung oder Administratorkonto fehlt");
                var objects=objects(con);
                if(files!=manifest.files() || objects.size()!=manifest.objects()) throw new IOException("Unvollständiges Archiv");
                for(var ref:objects.entrySet()){
                    var obj=archive.getEntry(BackupArchive.objectName(ref.getKey()));
                    if(obj==null || obj.getSize()!=ref.getValue()) throw new IOException("Objekt fehlt");
                }
                sql.execute("select setval('events_id_seq',greatest(1,coalesce(max(id),0))) from events");
                try(var seq=con.prepareStatement("select setval('group_revision',greatest(?,coalesce(max(revision),1))) from user_groups")){
                    seq.setLong(1,manifest.groupSequence());
                    seq.execute();
                }
                sql.execute("update storage_policy set store_id=gen_random_uuid(),days=0,revision=gen_random_uuid(),last_run=null,last_result=''");
                Files.writeString(data.resolve("objects/.depot-store"),value(con,"select store_id from storage_policy"));
                con.commit();
            }
        }finally{db.close();}
        if(!Files.notExists(data.resolve("postgres/postmaster.pid"))) throw new IOException("Testdatenbank noch aktiv");
    }
}
