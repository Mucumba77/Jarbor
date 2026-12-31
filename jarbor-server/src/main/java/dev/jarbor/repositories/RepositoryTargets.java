package dev.jarbor.repositories;

import dev.jarbor.identity.PermissionTargets;
import org.springframework.stereotype.Component;
import static dev.jarbor.shared.Inputs.require;

@Component
class RepositoryTargets implements PermissionTargets {
    private final Catalog catalog;
    private final ReleasePolicy releases;

    RepositoryTargets(Catalog catalog,ReleasePolicy releases){
        this.catalog=catalog;
        this.releases=releases;
    }

    private static Kind kind(Catalog.Repo repo){
        if(repo.local())return Kind.LOCAL;
        return repo.virtual()?Kind.VIRTUAL:Kind.REMOTE;
    }

    @Override public Target resolve(String key,String path){
        var repo=catalog.get(key);
        Restriction restriction=Restriction.NONE;
        if(!repo.enabled())restriction=Restriction.DISABLED;
        else if(!repo.options().accepts(path))restriction=Restriction.FILTERED;
        else if(repo.remote() && catalog.internal(path))restriction=Restriction.INTERNAL;
        return new Target(repo.key(),kind(repo),repo.members(),restriction,Catalog.acceptsVersion(repo,path),
                repo.local() && releases.protectedTarget(repo.key()));
    }

    @Override public Kind lockForRule(String key){
        var repo=catalog.get(key);
        catalog.guard(repo,false);
        return kind(repo);
    }

    @Override public void lockForToken(String key){
        var repo=catalog.get(key);
        require(repo.local(),"Schreibziel muss lokal sein");
        catalog.guard(repo,false);
    }
}
