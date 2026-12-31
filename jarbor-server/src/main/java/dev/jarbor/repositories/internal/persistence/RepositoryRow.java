package dev.jarbor.repositories.internal.persistence;

import dev.jarbor.shared.Inputs;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.RepoOptions;
import java.util.List;
import java.util.UUID;

/** Snapshots are read from the database even when the caller has a long-lived persistence context. */
record RepositoryRow(String key,String type,String policy,String url,String members,boolean offline,
                     boolean enabled,long revision,String settings,String credential,UUID instanceId) {
    // Reuse only the immutable result of parsing identical non-secret JSON. The row, revision,
    // credential and route are always fresh. Concurrent misses can safely parse independently.
    private record Parsed(String json,boolean remote,RepoOptions options){}
    private static volatile Parsed last;

    private RepoOptions options(){
        boolean remote=type.equals("remote");
        var cached=last;
        if(cached!=null && cached.remote()==remote && cached.json().equals(settings))return cached.options();
        var parsed=RepoOptions.parse(Inputs.json.readTree(settings),remote);
        last=new Parsed(settings,remote,parsed);
        return parsed;
    }

    Catalog.Repo snapshot(){
        var options=options();
        return new Catalog.Repo(key,type,policy,url,members.isEmpty()?List.of():List.of(members.split(",")),
                offline,0,0,enabled,revision,options,credential,instanceId);
    }
}
