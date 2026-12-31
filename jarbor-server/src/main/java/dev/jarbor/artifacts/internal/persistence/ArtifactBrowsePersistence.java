package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.artifacts.ArtifactPage;
import dev.jarbor.artifacts.ArtifactPage.*;
import java.util.*;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.*;
import static dev.jarbor.artifacts.internal.persistence.ArtifactNative.*;

/** PostgreSQL DISTINCT ON chooses one physical source before paging. JSONB containment
 * keeps the same Maven index and path visibility rules for comparisons and browsing. */
@Repository
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
public class ArtifactBrowsePersistence {
    private final ArtifactNative db;
    private final Catalog c;
    ArtifactBrowsePersistence(ArtifactNative db,Catalog c){
        this.db=db;
        this.c=c;
    }

    public List<Storage.Item> locations(Rights rights,String path,String metadata){
        var args=new ArrayList<Object>(List.of(path,metadata));
        String visible=PathFilter.visible(c,null,args,rights);
        return db.rows("select "+SUMMARY+" from artifacts where path in (?,?) and "+visible,args)
                .stream().map(ArtifactNative::item).toList();
    }

    public ArtifactPage<Entry> tree(Catalog.Repo target,Rights rights,String prefix,boolean snapshot,String owner,int offset,int limit){
        var args=new ArrayList<Object>(List.of(prefix.length()+1,prefix));
        String visible=PathFilter.visible(c,target,args,rights);
        if(snapshot){
            if(owner!=null){
                visible+=" and repo=?";
                args.add(owner);
            }else{
                visible+=" and strpos(substr(path,?),'-SNAPSHOT')>0";
                args.add(prefix.length()+1);
            }
        }
        // Select one physical file per child in repository order before applying pagination.
        String query="""
            with files as (
               select %s,substr(path,?) as rel from artifacts where starts_with(path,?) and
            """.formatted(SUMMARY)+visible+"""
            ), children as (
               select *,split_part(rel,'/',1) as name, strpos(rel,'/')>0 as folder from files
            ), chosen as (
               select distinct on (folder,name) * from children
               order by folder,name,array_position(string_to_array(?,','),repo),repo
            )
            """;
        args.add(String.join(",",target.members()));
        long total=db.count(query+"select count(*) from chosen",args);
        args.add(limit);
        args.add(offset);
        var items=db.rows(query+"select * from chosen order by folder desc,name limit ? offset ?",args).stream().map(row->{
            String name=row.get("name",String.class);
            boolean folder=row.get("folder",Boolean.class);
            return new Entry(name,prefix+name,folder,folder?null:item(row));
        }).toList();
        return new ArtifactPage<>(total,items);
    }

    public ArtifactPage<Related> versions(Catalog.Repo source,Rights rights,MavenCoordinates mv,int offset,int limit){
        var match=Map.of("groupId",mv.groupId(),"artifactId",mv.artifactId(),
                "classifier",mv.classifier(),"extension",mv.extension());
        var args=new ArrayList<Object>(List.of(Inputs.json.valueToTree(match).toString(),mv.version()));
        String where=" from artifacts where maven @> cast(? as jsonb) and maven->>'version'<>? and "+PathFilter.visible(c,source,args,rights);
        long total=db.count("select count(distinct maven->>'version')"+where,args);
        args.add(limit);
        args.add(offset);
        var rows=db.rows("select * from (select distinct on (maven->>'version') maven->>'version' as v,path,sha256,created"
                +where+" order by maven->>'version',created desc,path) versions order by created desc,path limit ? offset ?",args);
        return new ArtifactPage<>(total,rows.stream().map(r->new Related(r.get("v",String.class),r.get("path",String.class),
                r.get("sha256",String.class),instant(r.get("created")))).toList());
    }

    public ArtifactPage<ModuleFile> moduleFiles(Catalog.Repo source,Rights rights,MavenCoordinates mv,String path,
                                       boolean all,String q,int offset,int limit){
        var gav=Map.of("groupId",mv.groupId(),"artifactId",mv.artifactId(),"version",mv.version());
        var args=new ArrayList<Object>();
        args.add(Inputs.json.valueToTree(gav).toString());
        String where=" from artifacts where maven @> cast(? as jsonb) and "+PathFilter.visible(c,all?null:source,args,rights);
        if(!all){
            // Same stem as MavenCoordinates.buildPath, including directory and full snapshot stamp.
            // Strip only the parsed suffix, so build -1 never includes -10 or an unstamped snapshot.
            where+="""
                     and left(path, -(1 + length(maven->>'extension') +
                       case when maven->>'classifier'='' then 0 else 1 + length(maven->>'classifier') end))=?
                    """;
            args.add(mv.buildPath(path));
        }
        if(!q.isBlank()){
            String term=q.strip().toLowerCase(Locale.ROOT);
            where+=" and (strpos(lower(repo),?)>0 or strpos(lower(reverse(split_part(reverse(path),'/',1))),?)>0)";
            args.add(term);
            args.add(term);
        }
        long total=db.count("select count(*)"+where,args);
        args.add(source.key());
        args.add(limit);
        args.add(offset);
        var rows=db.rows("select repo,path,sha256,size,created,maven->>'classifier' as classifier,maven->>'extension' as ext"
                +where+" order by (repo=?) desc,repo,path limit ? offset ?",args);
        return new ArtifactPage<>(total,rows.stream().map(r->new ModuleFile(r.get("repo",String.class),r.get("path",String.class),
                r.get("sha256",String.class),r.get("size",Number.class).longValue(),instant(r.get("created")),
                r.get("classifier",String.class),r.get("ext",String.class))).toList());
    }

    public ArtifactPage<Variant> variants(Rights rights,Map<String,String> identity,String repo,String path,String q,int offset,int limit){
        var args=new ArrayList<Object>(List.of(Inputs.json.valueToTree(identity).toString(),repo,path));
        String where=" from artifacts where maven @> cast(? as jsonb) and (repo,path)<>(?,?) and "+PathFilter.visible(c,null,args,rights);
        if(!q.isBlank()){
            var term=q.strip().toLowerCase(Locale.ROOT);
            where+=" and (strpos(lower(repo),?)>0 or strpos(lower(maven->>'version'),?)>0"
                    +" or strpos(lower(reverse(split_part(reverse(path),'/',1))),?)>0)";
            args.addAll(List.of(term,term,term));
        }
        long total=db.count("select count(*)"+where,args);
        args.add(limit);
        args.add(offset);
        var rows=db.rows("select repo,path,maven->>'version' as v,sha256,created"+where+
                " order by created desc,repo,path limit ? offset ?",args);
        return new ArtifactPage<>(total,rows.stream().map(r->new Variant(r.get("repo",String.class),r.get("path",String.class),
                r.get("v",String.class),r.get("sha256",String.class),instant(r.get("created")))).toList());
    }
}
