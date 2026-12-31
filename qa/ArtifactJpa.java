package dev.jarbor.operations;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.ArtifactLookup;
import dev.jarbor.artifacts.ArtifactLookup.Location;
import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.artifacts.internal.persistence.ArtifactBrowsePersistence;
import dev.jarbor.artifacts.internal.persistence.ArtifactPersistence;
import dev.jarbor.artifacts.internal.persistence.ArtifactSearchPersistence;
import dev.jarbor.artifacts.internal.persistence.MavenIndexPersistence;
import dev.jarbor.artifacts.internal.persistence.TrashPersistence;
import dev.jarbor.identity.ArtifactPresence;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import jakarta.persistence.EntityManagerFactory;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** PostgreSQL contract of the artifact store in OrphanRetention's disposable cluster. */
public final class ArtifactJpa {
    private static final String REPO="libs-release-local",MODULE="org/qa/sample/";
    private static final String POM=MODULE+"1.0/sample-1.0.pom",XML=MODULE+"maven-metadata.xml";
    private static final String SECOND=MODULE+"2.0/sample-2.0.pom";
    private static final String REMOTE="central-proxy",NAME="shared-1.jar";

    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private static Storage.Item item(String path,String digit,long size){
        return new Storage.Item(REPO,path,size,digit.repeat(64),digit.repeat(40),digit.repeat(32),
                digit.repeat(128),Instant.EPOCH);
    }

    private static String receipt(String actor,long time,String hash){
        return Inputs.json.valueToTree(Map.of("actor",actor,"time",time,"hashes",Map.of("sha256",hash))).toString();
    }

    private static void receipts(ArtifactPersistence store,JdbcTemplate db){
        check(store.publish(item(XML,"c",42),true)==1,"Metadata insert");
        long since=1_800_000_000L;
        var first="a".repeat(64);
        store.remember(REPO,XML,receipt("owner",since,first),since);
        check(store.accepts(REPO,XML,"owner",since,"sha256",first),"Inclusive receipt cutoff");
        check(!store.accepts(REPO,XML,"other",since,"sha256",first)
                && !store.accepts(REPO,XML,"owner",since+1,"sha256",first)
                && !store.accepts(REPO,XML,"owner",since,"sha1",first)
                && !store.accepts(REPO,POM,"owner",since,"sha256",first),"Receipt scope or expiry");

        String hashes="select submitted_hashes from artifacts where repo=? and path=?";
        store.remember(REPO,XML,receipt("owner",since+1,"b".repeat(64)),since+1);
        check(Inputs.json.readTree(db.queryForObject(hashes,String.class,REPO,XML)).size()==1,
                "Expired receipts must be discarded on write");
        // Identical timestamps force insertion order to decide which receipt is evicted.
        for(int i=1;i<=32;i++)store.remember(REPO,XML,receipt("owner",since+1,"%064x".formatted(i)),since+1);
        var entries=Inputs.json.readTree(db.queryForObject(hashes,String.class,REPO,XML));
        check(entries.size()==32,"Receipt limit");
        for(int i=0;i<32;i++)check("%064x".formatted(32-i).equals(
                entries.path(i).path("hashes").path("sha256").stringValue()),"Receipt order at "+i);
        check(store.accepts(REPO,XML,"owner",since+1,"sha256","%064x".formatted(1))
                && !store.accepts(REPO,XML,"owner",since+1,"sha256","b".repeat(64)),"Receipt eviction");
    }

    private static void indexes(ArtifactPersistence store,JdbcTemplate db,MavenIndexPersistence maven,ArtifactUsageIndex usage){
        check(store.publish(item(SECOND,"d",27),false)==1,"Second POM insert");
        check(db.update("update artifacts set maven=null where repo=? and path in (?,?)",REPO,SECOND,XML)==2,
                "Missing Maven index fixture");
        check(maven.rebuildBatch()==2 && maven.rebuildBatch()==0,"Restartable Maven index batch");
        check(db.queryForObject("""
                select count(*) from artifacts where repo=? and (
                  (path=? and maven='{}'::jsonb) or
                  (path=? and maven @> '{"groupId":"org.qa","artifactId":"sample","version":"2.0","extension":"pom"}'))
                """,Long.class,REPO,XML,SECOND)==2,"Rebuilt Maven coordinates and non-coordinate metadata");

        var pending=usage.pending(64);
        check(pending.stream().map(Storage.Item::path).toList().equals(List.of(POM,SECOND)),"Pending POM order and filter");
        var valid=pending.getFirst();
        var stale=pending.getLast();
        var edges=Inputs.json.readTree("[{\"target\":{\"artifactId\":\"dep\"},\"optional\":false}]");
        // Change only the hash between selection and completion. Both paths now refer to the same bytes.
        check(store.publish(item(SECOND,"b",valid.size()),true)==1,"Replace selected POM");
        usage.complete(List.of(
                new ArtifactUsageIndex.Update(REPO,SECOND,stale.sha256(),stale.size(),"ok",edges),
                new ArtifactUsageIndex.Update(REPO,POM,valid.sha256(),valid.size(),"ok",edges)));
        check(db.queryForObject("""
                select usage_state is null and usage_edges is null and usage_format is null
                from artifacts where repo=? and path=?
                """,Boolean.class,REPO,SECOND),"Stale POM result must not mark new bytes as indexed");
        var remaining=usage.pending(64);
        check(remaining.size()==1 && remaining.getFirst().path().equals(SECOND)
                && remaining.getFirst().sha256().equals(valid.sha256()),"Only the replacement should remain pending");
        usage.complete(List.of(new ArtifactUsageIndex.Update(REPO,SECOND,valid.sha256(),valid.size(),"failed",null)));
        check(db.queryForObject("""
                select usage_state='failed' and usage_edges is null and usage_format=2
                from artifacts where repo=? and path=?
                """,Boolean.class,REPO,SECOND),"No edges must use SQL NULL");
        usage.retry(valid.sha256());
        check(usage.pending(64).equals(remaining) && db.queryForObject("""
                select usage_state='ok' and usage_format=2 and usage_edges=cast(? as jsonb)
                from artifacts where repo=? and path=?
                """,Boolean.class,edges.toString(),REPO,POM),"Retry must preserve valid edges sharing the same hash");
    }

    private static Rights.Rule read(String repo,String prefix){
        return new Rights.Rule(UUID.randomUUID(),"user","qa",repo,prefix,"read");
    }

    private static void pages(AnnotationConfigApplicationContext context,JdbcTemplate db){
        var stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        var search=context.getBean(ArtifactSearchPersistence.class);
        var browse=context.getBean(ArtifactBrowsePersistence.class);
        var repo=context.getBean(Catalog.class).get(REPO);
        var rights=new Rights("scoped",List.of(read(REPO,"org/scale")));
        var filter=Map.of("groupId","org.scale","match","exact");
        check(db.update("""
                insert into artifacts(repo,path,size,sha256,sha1,md5,sha512,maven)
                select ?, 'org/scale/lib-'||n||'/1/lib-'||n||'-1.'||ext,n,lpad(to_hex(n),64,'0'),'','','',
                    jsonb_build_object('groupId','org.scale','artifactId','lib-'||n,'version','1',
                                       'classifier','','extension',ext)
                from generate_series(1,501) n cross join (values ('jar'),('pom')) as formats(ext)
                """,REPO)==1002,"Two file types per module");
        for(int limit:List.of(1,100)){
            stats.clear();
            var files=search.search(rights,filter,0,limit,false);
            check(files.get("total").equals(1002L) && ((List<?>)files.get("items")).size()==limit
                    && stats.getPrepareStatementCount()==3 && stats.getEntityLoadCount()==0,
                    "File search must use routes, page and count for "+limit+" hits");
            stats.clear();
            var fragments=search.search(rights,Map.of("artifactId","IB-"),0,limit,false);
            check(fragments.get("total").equals(1002L) && ((List<?>)fragments.get("items")).size()==limit
                    && stats.getPrepareStatementCount()==4 && stats.getEntityLoadCount()==0,
                    "Artifact fragment search adds one SET LOCAL for "+limit+" hits");
            stats.clear();
            var modules=search.search(rights,filter,0,limit,true);
            check(modules.get("total").equals(501L) && ((List<?>)modules.get("items")).size()==limit
                    && stats.getPrepareStatementCount()==2 && stats.getEntityLoadCount()==0,
                    "Module search must use routes and one window query for "+limit+" groups");
            stats.clear();
            var tree=browse.tree(repo,rights,"org/scale/",false,null,0,limit);
            check(tree.total()==501 && tree.items().size()==limit && tree.items().stream().allMatch(e->e.folder())
                    && stats.getPrepareStatementCount()==2 && stats.getEntityLoadCount()==0,
                    "Physical tree must use count and page for "+limit+" folders");
        }
        stats.clear();
        var end=search.search(rights,filter,1000,100,false);
        check(end.get("total").equals(1002L) && ((List<?>)end.get("items")).size()==2
                && stats.getPrepareStatementCount()==2 && stats.getEntityLoadCount()==0,
                "Last non-empty file page must avoid a separate count");
        stats.clear();
        var hits=search.exact(rights,REPO,Map.of("g","org.scale"),true,true,1002,path->true);
        check(hits.size()==1002 && hits.stream().allMatch(h->h.item()!=null && h.path().equals(h.item().path()))
                && stats.getPrepareStatementCount()==2 && stats.getEntityLoadCount()==0,
                "GAVC metadata projection beyond the configured fetch size must use routes and one select");
    }

    private static void lookups(ArtifactPersistence store,ArtifactLookup lookup){
        String path="org/qa/team/shared/1/"+NAME,peer="org/qa/team-x/shared/1/"+NAME;
        var file=item(path,"e",53);
        var hash=file.sha256();
        store.link(file,REPO,peer);
        store.link(file,REPO,path);
        store.link(file,REMOTE,path);
        store.link(file,REMOTE,"com/firma/shared/1/"+NAME);

        var local=new Location(REPO,path);
        var remote=new Location(REMOTE,path);
        var rights=new Rights("scoped",List.of(read(REPO,"org/qa/team"),read(REMOTE,"")));
        var builds=lookup.buildFiles(rights);
        check(builds.matching(hash,false,null,null,NAME).equals(List.of(local))
                && builds.matching(hash,false,REMOTE,null,NAME).isEmpty(),"Build outputs must be local and readable");
        var both=List.of(remote,local);
        var dependencies=builds.matching(hash,true,null,null,NAME);
        check(dependencies.size()==2 && dependencies.containsAll(both)
                && builds.matching(hash,true,REMOTE,null,NAME).equals(List.of(remote))
                && builds.matching(hash,true,REPO,peer,null).isEmpty(),"Dependency ambiguity and path restrictions");
        check(lookup.search(rights,"name",NAME,"").equals(both)
                && lookup.search(rights,"sha256",hash,REPO+","+REMOTE).equals(both)
                && lookup.search(rights,"sha1",file.sha1(),REMOTE).equals(List.of(remote)),
                "Search must exclude siblings and private remote groups before ordering");

        var localOnly=new Rights("scoped",List.of(read(REPO,"org/qa/team")));
        var source=lookup.checksum(localOnly,hash,null).orElseThrow();
        check(source.repo().equals(REPO) && source.path().equals(path)
                && lookup.checksum(localOnly,null,file.sha1()).orElseThrow().equals(source),
                "Checksum lookup must select the authorized file");
        var hidden=new Rights("scoped",List.of(read(REPO,"org/qa/tea"),read(REMOTE,"com/firma")));
        check(lookup.checksum(hidden,hash,null).isEmpty() && lookup.search(hidden,"name",NAME,"").isEmpty()
                && lookup.buildFiles(hidden).matching(hash,true,null,null,NAME).isEmpty(),
                "Partial prefixes and private remote groups must grant no access");
    }

    private static void reservation(ArtifactPersistence store,Statistics stats,String repo,String path,
                                    boolean inTrash,boolean hashConflict){
        stats.clear();
        var result=store.reservation(repo,path,"a".repeat(64));
        check(result.inTrash()==inTrash && result.hashConflict()==hashConflict
                && stats.getPrepareStatementCount()==1 && stats.getEntityLoadCount()==0,
                "Release reservation must use one projection for "+repo+"/"+path);
    }

    public static void verify(AnnotationConfigApplicationContext context){
        var db=context.getBean(JdbcTemplate.class);
        var store=context.getBean(ArtifactPersistence.class);
        var presence=context.getBean(ArtifactPresence.class);
        var stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        var tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        var original=item(POM,"a",11);
        var changed=item(POM,"b",27);
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            reservation(store,stats,REPO,POM,false,false);
            db.update("insert into purged_paths(repo,path) values(?,?)",REPO,POM);
            reservation(store,stats,REPO,POM,false,false);
            db.update("update purged_paths set release_hash=? where repo=? and path=?",original.sha256(),REPO,POM);
            reservation(store,stats,REPO,POM,false,false);
            db.update("update purged_paths set release_hash=? where repo=? and path=?",changed.sha256(),REPO,POM);
            reservation(store,stats,REPO,POM,false,true);
            var archived=new Storage.Item(REPO,POM,changed.size(),changed.sha256(),changed.sha1(),changed.md5(),
                    changed.sha512(),changed.created(),"{}",UUID.randomUUID());
            context.getBean(TrashPersistence.class).archive(REPO,POM,"qa","DELETE",false,false,List.of(archived));
            reservation(store,stats,REPO,POM,true,true);
            reservation(store,stats,REMOTE,POM,false,false);
            reservation(store,stats,REPO,SECOND,false,false);
            db.update("delete from purged_paths where repo=? and path=?",REPO,POM);
            reservation(store,stats,REPO,POM,true,false);
        });
        reservation(store,stats,REPO,POM,false,false);
        System.out.println("Artifact JPA: trash, release hash, repository and path isolation in one reservation query passed");
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            check(store.find(REPO,POM)==null && store.annotated(REPO,POM)==null,"Missing artifact");
            check(store.publish(original,false)==1,"Initial publication");
            stats.clear();
            check(presence.exists(REPO,POM) && !presence.exists(REMOTE,POM) && !presence.exists(REPO,SECOND),
                    "Permission checks must use the exact repository and path");
            check(stats.getPrepareStatementCount()==3 && stats.getEntityLoadCount()==0,
                    "Permission preview must only query artifact presence");
            check(db.update("""
                    update artifacts set properties='{"stage":["qa"]}',usage_state='ok',
                        usage_edges='[{"artifactId":"dep"}]',usage_format=2
                    where repo=? and path=? and sha256=? and maven @> '{"groupId":"org.qa",
                        "artifactId":"sample","version":"1.0","classifier":"","extension":"pom"}'
                    """,REPO,POM,original.sha256())==1,"JDBC must see the insert and Maven index before commit");

            stats.clear();
            var summary=store.find(REPO,POM);
            check(summary.hashes().equals(original.hashes()) && summary.size()==original.size()
                    && summary.propertyRevision()!=null && "{}".equals(summary.propertyJson()),"Summary projection");
            check(stats.getPrepareStatementCount()==1 && stats.getEntityLoadCount()==0,"Summary must use one projection");
            var annotated=store.annotated(REPO,POM);
            check(stats.getPrepareStatementCount()==2 && annotated.propertyRevision().equals(summary.propertyRevision())
                    && "qa".equals(Inputs.json.readTree(annotated.propertyJson()).path("stage").path(0).stringValue()),
                    "Annotated read must see the JDBC change in one query");

            check(store.publish(changed,false)==0 && annotated.equals(store.annotated(REPO,POM)),
                    "Immutable replacement must leave the entire link unchanged");
            check(store.publish(original,false)==1,"Identical publication");
            var same=store.annotated(REPO,POM);
            check(same.propertyRevision().equals(annotated.propertyRevision()) && same.propertyJson().equals(annotated.propertyJson())
                    && db.queryForObject("""
                        select usage_state='ok' and usage_format=2 and usage_edges='[{"artifactId":"dep"}]'::jsonb
                        from artifacts where repo=? and path=?
                        """,Boolean.class,REPO,POM),"Identical bytes must preserve properties, revision and POM index");
            db.update("update artifacts set usage_state='failed' where repo=? and path=?",REPO,POM);
            check(store.publish(original,true)==1 && db.queryForObject(
                    "select usage_state is null from artifacts where repo=? and path=?",Boolean.class,REPO,POM),
                    "Identical publication must retry failed indexing");

            db.update("update artifacts set usage_state='ok',usage_edges='[]' where repo=? and path=?",REPO,POM);
            check(store.publish(changed,true)==1,"Mutable replacement");
            var replacement=store.annotated(REPO,POM);
            check(replacement.hashes().equals(changed.hashes()) && replacement.size()==changed.size()
                    && "{}".equals(replacement.propertyJson()) && !replacement.propertyRevision().equals(same.propertyRevision())
                    && db.queryForObject("""
                        select sha256=? and usage_state is null and usage_edges is null
                        from artifacts where repo=? and path=?
                        """,Boolean.class,changed.sha256(),REPO,POM),"New bytes must invalidate properties and POM index");
            check(db.queryForObject("select count(*) from orphan_observations where sha256=?",Long.class,original.sha256())==1,
                    "The trigger must track the replaced hash before rollback");
            receipts(store,db);
            indexes(store,db,context.getBean(MavenIndexPersistence.class),context.getBean(ArtifactUsageIndex.class));
            lookups(store,context.getBean(ArtifactLookup.class));
        });
        check(!presence.exists(REPO,POM),"Artifact presence must follow the publication rollback");
        check(db.queryForObject("select count(*) from artifacts where repo=? and path in (?,?,?)",Long.class,REPO,POM,XML,SECOND)==0
                && db.queryForObject("select count(*) from artifacts where sha256=?",Long.class,"e".repeat(64))==0
                && db.queryForObject("select count(*) from orphan_observations where sha256=?",Long.class,original.sha256())==0,
                "Artifact links, receipts and trigger changes must roll back together");
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            pages(context,db);
        });
        check(db.queryForObject("select count(*) from artifacts where repo=? and path like 'org/scale/%'",
                Long.class,REPO)==0,"Search fixtures must roll back");
        System.out.println("Artifact JPA: JDBC visibility, projections, publication, Maven rebuild, stale POM batch, retry, scoped build/search/checksum lookups, receipts and rollback passed");
        System.out.println("Artifact JPA: 1/100 rows, exact/fragment/module/tree statements 3/4/2/2, final file page 2, 1002 GAVC projections 2 passed");
    }
}
