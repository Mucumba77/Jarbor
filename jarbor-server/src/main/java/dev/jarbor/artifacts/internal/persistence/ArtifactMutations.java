package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.artifacts.CoordinateSearch;
import dev.jarbor.artifacts.Storage;
import jakarta.persistence.EntityManager;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Repository
public class ArtifactMutations {
    private final EntityManager em;
    private final ArtifactMutationStore files;

    ArtifactMutations(EntityManager em,ArtifactMutationStore files){
        this.em=em;
        this.files=files;
    }

    public List<Storage.Item> directory(String repo,String directory){return files.directory(repo,directory+"/");}
    public boolean hasFiles(String repo,String directory){return files.hasFiles(repo,directory+"/");}

    private static void changed(int count){
        if(count!=1)throw new ResponseStatusException(HttpStatus.CONFLICT,"Die Datei oder ihre Eigenschaften wurden geändert. Bitte neu laden.");
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public UUID properties(Storage.Item file,String json){
        var revision=UUID.randomUUID();
        changed(files.updateProperties(file.repo(),file.path(),file.propertyRevision(),json,revision));
        return revision;
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void remove(Storage.Item file){
        changed(files.remove(file.repo(),file.path(),file.sha256(),file.propertyRevision()));
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void link(Storage.Item file,String repo,String path){
        var entity=new ArtifactEntity();
        entity.repo=repo;
        entity.path=path;
        entity.size=file.size();
        entity.sha256=file.sha256();
        entity.sha1=file.sha1();
        entity.md5=file.md5();
        entity.sha512=file.sha512();
        entity.properties=file.propertyJson();
        entity.maven=CoordinateSearch.json(path);
        em.persist(entity);
        // Quota checks and trigger-based reference tracking read the database in the same transaction.
        em.flush();
        em.detach(entity);
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void index(Storage.Item previous,Storage.Item next){
        if(previous==null)link(next,next.repo(),next.path());
        else changed(files.updateIndex(next.repo(),next.path(),previous.propertyRevision(),previous.sha256(),
                next.size(),next.sha256(),next.sha1(),next.md5(),next.sha512(),"[]"));
    }
}
