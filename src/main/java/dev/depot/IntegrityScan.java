package dev.depot;

import java.io.*;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.sql.*;
import java.util.HexFormat;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.stereotype.Component;

import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** Inspect immutable content once per hash, using the references from one catalog snapshot. */
@Component
class IntegrityScan {
    record ObjectRef(String sha256,String repo,String path,boolean trash,long references,long size,long maxSize){}
    interface Progress {
        boolean cancelled();
        void inventory(Statement statement);
        void total(long count);
        void bytes(int count);
        void checked(ObjectRef ref,String reason);
    }

    private final Path root;
    private final Catalog catalog;
    private final ObjectFiles files;
    IntegrityScan(Storage storage,ObjectFiles files,Catalog catalog){
        this.root=storage.root();this.files=files;this.catalog=catalog;
    }

    // PostgreSQL materializes the cursor at statement commit (spilling to disk when
    // necessary). No open transaction or catalog snapshot during long filesystem reads.
    private static final String INVENTORY="""
            declare depot_integrity no scroll cursor with hold for
            with paths as (
              select sha256,repo,path,false as trash,size from artifacts
              union all
              select f.sha256,b.repo,f.path,true,f.size from trash_files f join trash_batches b on b.id=f.batch
            ), objects as (
              select distinct on (sha256) sha256,repo,path,trash,count(*) over w as refs,
                  min(size) over w as min_size,max(size) over w as max_size
              from paths window w as (partition by sha256)
              order by sha256,trash,repo,path
            )
            select *,count(*) over () as total from objects order by sha256
            """;

    void run(Progress progress) throws IOException {
        var db=catalog.db;
        String id=db.queryForObject("select store_id::text from storage_policy where bound",String.class);
        files.bind(id,true,java.util.Set.of());
        byte[] buffer=new byte[128*1024];
        db.execute((ConnectionCallback<Void>)con->{
            if(!con.getAutoCommit())throw new SQLException("Integritätsprüfung benötigt eine eigene Verbindung");
            try(var stmt=con.createStatement()){
                progress.inventory(stmt);
                try {
                    if(progress.cancelled())return null;
                    stmt.execute(INVENTORY);
                }catch(SQLException e){
                    if(progress.cancelled() && "57014".equals(e.getSQLState()))return null;
                    throw e;
                }finally{progress.inventory(null);}
                try {
                    boolean first=true;
                    while(!progress.cancelled()){
                        try(var rows=stmt.executeQuery("fetch forward 128 from depot_integrity")){
                            if(!rows.next())break;
                            if(first){progress.total(rows.getLong("total"));first=false;}
                            do{
                                if(progress.cancelled())break;
                                var ref=new ObjectRef(rows.getString("sha256"),rows.getString("repo"),rows.getString("path"),
                                        rows.getBoolean("trash"),rows.getLong("refs"),rows.getLong("min_size"),rows.getLong("max_size"));
                                String reason=inspect(root,ref,buffer,progress);
                                if(!progress.cancelled())progress.checked(ref,reason);
                            }while(rows.next());
                        }
                    }
                }finally{stmt.execute("close depot_integrity");}
            }
            return null;
        });
        if(!progress.cancelled())files.bind(id,true,java.util.Set.of());
    }

    private static BasicFileAttributes attributes(Path path) throws IOException {
        return Files.readAttributes(path,BasicFileAttributes.class,NOFOLLOW_LINKS);
    }
    static String inspect(Path root,ObjectRef ref,byte[] buffer,Progress progress){
        String hash=ref.sha256();
        if(hash.length()!=64 || !ObjectFiles.valid(hash.substring(0,2),hash) ||
                ref.size()<0 || ref.size()>Storage.MAX_FILE || ref.size()!=ref.maxSize())return "metadata";
        Path dir=root.resolve(hash.substring(0,2)),file=dir.resolve(hash);
        try{
            if(!attributes(root).isDirectory() || !attributes(dir).isDirectory())return "unreadable";
            var before=attributes(file);
            if(!before.isRegularFile())return "unreadable";
            if(before.size()!=ref.size())return "size";
            var digest=Storage.hash("sha256");
            long count=0;
            try(var in=Files.newInputStream(file,NOFOLLOW_LINKS)){
                while(!progress.cancelled()){
                    int n=in.read(buffer);
                    if(n<0)break;
                    count+=n;
                    progress.bytes(n);
                    if(count>ref.size())return "size";
                    digest.update(buffer,0,n);
                }
            }
            if(progress.cancelled())return null;
            if(count!=ref.size())return "size";
            var after=attributes(file);
            if(!after.isRegularFile() || !java.util.Objects.equals(before.fileKey(),after.fileKey())
                    || !before.lastModifiedTime().equals(after.lastModifiedTime()))return "unreadable";
            return HexFormat.of().formatHex(digest.digest()).equals(hash)?null:"checksum";
        }catch(NoSuchFileException e){return "missing";}
        catch(IOException|SecurityException e){return "unreadable";}
    }
}
