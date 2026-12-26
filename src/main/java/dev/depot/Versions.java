package dev.depot;

import java.io.*;
import java.nio.file.Files;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.apache.maven.artifact.repository.metadata.*;
import org.apache.maven.artifact.repository.metadata.io.xpp3.MetadataXpp3Writer;
import org.apache.maven.artifact.versioning.ComparableVersion;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
class Versions {
    private final Storage store;
    private final Catalog c;

    Versions(Storage store,Catalog c){this.store=store;this.c=c;}

    record Version(String directory,String group,String artifact,String version){
        String index(){return parent(directory)+"/maven-metadata.xml";}
        String coordinates(){return group+":"+artifact+":"+version;}
    }
    static String parent(String path){return path.substring(0,Math.max(0,path.lastIndexOf('/')));}
    static String name(String path){return path.substring(path.lastIndexOf('/')+1);}

    // A version operation is restricted to the immediate files of a conventional Maven directory.
    static Version of(String path){
        String directory=parent(path);
        String module=parent(directory);
        String group=parent(module);
        if(group.isEmpty()) return null;
        String artifact=name(module), version=name(directory);
        String file=name(path);
        if(!Storage.snapshot(path)){
            String base=artifact+"-"+version;
            if(!file.startsWith(base+".") && !file.startsWith(base+"-")) return null;
        }
        return new Version(directory,group.replace('/','.'),artifact,version);
    }

    // Only the affected version changes. Preserve all other versions, including concurrent deployments.
    void reconcile(Catalog.Repo repo,Version version,boolean add,String actor) throws IOException {
        if(version==null) return;
        String key=repo.key(),path=version.index();
        var old=store.find(key,path);
        if(old==null && !add) return;
        Metadata data=old==null?new Metadata():MavenXml.parse(Files.readAllBytes(store.file(old)));
        if(old!=null && (!version.group.equals(data.getGroupId()) || !version.artifact.equals(data.getArtifactId())
                || data.getVersion()!=null))
            throw new ResponseStatusException(CONFLICT,"Metadaten passen nicht zum Versionspfad");
        data.setGroupId(version.group);
        data.setArtifactId(version.artifact);
        var versions=new LinkedHashSet<String>();
        if(data.getVersioning()!=null) versions.addAll(data.getVersioning().getVersions());
        if(add){
            if(!versions.add(version.version)) return;
        } else {
            if(!versions.remove(version.version)) return;
            if(c.db.queryForObject("""
                select exists(select 1 from artifacts where repo=? and starts_with(path,?) and
                     strpos(substr(path,?),'/')=0)
                """,Boolean.class,key,version.directory+"/",version.directory.length()+2)) return;
        }
        if(versions.isEmpty()){
            c.db.update("delete from artifacts where repo=? and path=?",key,path);
        } else {
            var sorted=versions.stream().sorted(Comparator.comparing(ComparableVersion::new)).toList();
            var index=new Versioning();
            index.setVersions(sorted);
            index.setLatest(sorted.getLast());
            sorted.reversed().stream().filter(v->!v.endsWith("-SNAPSHOT")).findFirst().ifPresent(index::setRelease);
            index.setLastUpdated(DateTimeFormatter.ofPattern("yyyyMMddHHmmss").withZone(ZoneOffset.UTC).format(Instant.now()));
            data.setVersioning(index);
            var xml=new ByteArrayOutputStream();
            new MetadataXpp3Writer().write(xml,data);
            var item=store.store(repo,path,new ByteArrayInputStream(xml.toByteArray()),xml.size(),Map.of());
            c.db.update("""
                insert into artifacts(repo,path,size,sha256,sha1,md5,sha512,maven)
                values(?,?,?,?,?,?,?,'{}') on conflict(repo,path) do update set
                size=excluded.size,sha256=excluded.sha256,sha1=excluded.sha1,md5=excluded.md5,
                sha512=excluded.sha512,created=now(),submitted_hashes='[]'
                """,key,path,item.size(),item.sha256(),item.sha1(),item.md5(),item.sha512());
        }
        c.log(actor,"UPDATE_METADATA",key,path);
    }
}
