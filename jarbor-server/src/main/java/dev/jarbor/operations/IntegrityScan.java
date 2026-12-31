package dev.jarbor.operations;

import dev.jarbor.artifacts.ArtifactInspection;
import dev.jarbor.operations.internal.persistence.StoragePolicyStore;
import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import java.io.*;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.HexFormat;
import org.springframework.stereotype.Component;

import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** Inspect immutable content once per hash, using the references from one catalog snapshot. */
@Component
class IntegrityScan {
    record ObjectRef(String sha256,String repo,String path,boolean trash,long references,long size,long maxSize){}
    interface Progress {
        boolean cancelled();
        void inventory(Runnable cancel);
        void total(long count);
        void bytes(int count);
        void checked(ObjectRef ref,String reason);
    }

    private final Path root;
    private final ArtifactInspection inventory;
    private final StoragePolicyStore policy;
    private final ObjectFiles files;
    IntegrityScan(ArtifactInspection inventory,StoragePolicyStore policy,Storage storage,ObjectFiles files){
        this.inventory=inventory;
        this.policy=policy;
        this.root=storage.root();this.files=files;
    }

    void run(Progress progress) throws IOException {
        String id=policy.boundStoreId().orElseThrow(()->new IOException("Der Objektspeicher ist nicht zugeordnet.")).toString();
        files.bind(id,true,java.util.Set.of());
        byte[] buffer=new byte[128*1024];
        inventory.inspect(progress::cancelled,progress::inventory,row->{
            progress.total(row.total());
            var ref=new ObjectRef(row.sha256(),row.repo(),row.path(),row.trash(),row.refs(),row.minSize(),row.maxSize());
            String reason=inspect(root,ref,buffer,progress);
            if(!progress.cancelled())progress.checked(ref,reason);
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
            var digest=Checksums.digest("sha256");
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
