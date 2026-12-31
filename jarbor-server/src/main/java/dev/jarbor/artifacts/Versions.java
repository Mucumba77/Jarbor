package dev.jarbor.artifacts;

import dev.jarbor.artifacts.internal.persistence.ArtifactMutations;
import dev.jarbor.artifactmodel.ArtifactPath.Version;
import dev.jarbor.repositories.Catalog;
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
public class Versions {
    private final Storage store;
    private final ArtifactMutations mutations;
    private final Catalog c;

    Versions(ArtifactMutations mutations,Storage store,Catalog c){
        this.mutations=mutations;
        this.store=store;this.c=c;}

    // Only the affected version changes. Preserve all other versions, including concurrent deployments.
    public void reconcile(Catalog.Repo repo,Version version,boolean add,String actor) throws IOException {
        if(version==null) return;
        String key=repo.key(),path=version.index();
        var old=store.find(key,path);
        if(old==null && !add) return;
        Metadata data=old==null?new Metadata():MavenXml.parse(Files.readAllBytes(store.file(old)));
        if(old!=null && (!version.group().equals(data.getGroupId()) || !version.artifact().equals(data.getArtifactId())
                || data.getVersion()!=null))
            throw new ResponseStatusException(CONFLICT,"Metadaten passen nicht zum Versionspfad");
        data.setGroupId(version.group());
        data.setArtifactId(version.artifact());
        var versions=new LinkedHashSet<String>();
        if(data.getVersioning()!=null) versions.addAll(data.getVersioning().getVersions());
        if(add){
            if(!versions.add(version.version())) return;
        } else {
            if(!versions.remove(version.version())) return;
            if(mutations.hasFiles(key,version.directory())) return;
        }
        if(versions.isEmpty()){
            mutations.remove(old);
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
            mutations.index(old,item);
        }
        c.log(actor,"UPDATE_METADATA",key,path);
    }
}
