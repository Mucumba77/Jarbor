package dev.jarbor.analysis;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.artifacts.ArtifactUsageIndex.Coverage;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.PathVisibility;
import jakarta.persistence.EntityManagerFactory;
import java.util.*;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.support.TransactionTemplate;

/** PostgreSQL contract of the analysis queries in OrphanRetention's disposable Flyway cluster. */
public final class AnalysisJpa {
    private static final String REPO="libs-release-local",PREFIX="org/qa",ACTOR="qa-analysis";
    private static final MavenCoordinates TARGET=new MavenCoordinates("org.qa","lib","1","","jar");
    private static final Rights SCOPED=new Rights("scoped",List.of(
            new Rights.Rule(UUID.randomUUID(),"user","qa",REPO,PREFIX,"read")));

    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private static String pom(String name){return PREFIX+"/"+name+"/1/"+name+"-1.pom";}

    private static void insert(JdbcTemplate db,String repo,String path,String state,Integer format,Object edges){
        db.update("""
                insert into artifacts(repo,path,size,sha256,sha1,md5,sha512,maven,usage_state,usage_format,usage_edges)
                values(?,?,12,?,'','','',cast(? as jsonb),?,?,cast(? as jsonb))
                """,repo,path,"a".repeat(64),Inputs.json.writeValueAsString(Objects.requireNonNull(MavenCoordinates.of(path))),
                state,format,edges==null?null:Inputs.json.writeValueAsString(edges));
    }

    private static void seed(JdbcTemplate db){
        // Format 2.3 remains searchable for direct usage while the worker upgrades the declarations.
        insert(db,REPO,pom("legacy"),"ok",null,List.of(Map.of("target",TARGET,"scope","test")));
        insert(db,REPO,pom("pending"),null,2,null);
        insert(db,REPO,pom("failed"),"failed",2,null);
        var classified=new MavenCoordinates("org.qa","lib","1","tests","jar");
        var edges=List.of(new PomUsageIndex.Declaration(TARGET,"runtime",false,List.of()),
                new PomUsageIndex.Declaration(TARGET,"compile",false,List.of()),
                new PomUsageIndex.Declaration(TARGET,"runtime",true,List.of()),
                new PomUsageIndex.Declaration(classified,"test",false,List.of()));
        insert(db,REPO,pom("bridge"),"partial",2,edges);
        var intermediate=new MavenCoordinates("org.qa","bridge","1","tests","jar");
        insert(db,REPO,pom("root"),"ok",2,List.of(new PomUsageIndex.Declaration(intermediate,"provided",false,List.of())));
        insert(db,REPO,pom("hidden").replace("org/qa/","org/qa2/"),"ok",2,edges);
        insert(db,REPO,pom("classified").replace(".pom","-tests.pom"),"ok",2,edges);
    }

    private static void consumers(ArtifactUsageIndex index,List<PathVisibility> paths,Statistics stats){
        stats.clear();
        check(index.globalCoverage().equals(new Coverage(6,2,1,1)) &&
                index.coverage(paths).equals(new Coverage(5,2,1,1)) &&
                stats.getPrepareStatementCount()==2,"Main POM coverage and format upgrade");
        check(index.coverage(List.of()).equals(new Coverage(0,0,0,0)),"Empty access must not imply global coverage");
        stats.clear();
        var first=index.consumers(paths,TARGET,"",true,0,1);
        check(stats.getPrepareStatementCount()==2 && first.count()==2 && first.rows().size()==1,
                "Visible consumers before paging, one count and one page query");
        var bridge=first.rows().getFirst();
        check(bridge.repo().equals(REPO) && bridge.path().equals(pom("bridge"))
                && bridge.scopes().equals(List.of("compile","runtime")),"Distinct scopes and classifier isolation");
        var second=index.consumers(paths,TARGET,"",true,1,1);
        check(second.count()==2 && second.rows().getFirst().path().equals(pom("legacy"))
                && second.rows().getFirst().scopes().equals(List.of("test")),"Direct lookup during index upgrade");
        stats.clear();
        var count=index.consumers(paths,TARGET,"org.qa:bridge:1",false,0,1);
        check(count.count()==1 && count.rows().isEmpty() && stats.getPrepareStatementCount()==1,"GAV count without rows");
        check(index.consumers(paths,TARGET,"%",true,0,1).count()==0,"Search must not interpret wildcards");
    }

    private static void incoming(ArtifactUsageIndex index,List<PathVisibility> paths,Statistics stats){
        stats.clear();
        try(var stream=index.incoming(paths,TARGET,List.of(),10)){
            var edges=stream.toList();
            check(edges.size()==3 && edges.stream().allMatch(row->row.direct() && row.path().equals(pom("bridge"))),
                    "Only exact direct edges from format 2, readable main POMs");
            check(edges.stream().map(row->Inputs.json.readTree(row.json()).path("scope").stringValue()).toList()
                    .equals(List.of("runtime","compile","runtime")),"JSON edge order");
        }
        try(var stream=index.incoming(paths,TARGET,List.of(),2)){
            check(stream.count()==2,"Bounded stream");
        }
        var intermediate=new ArtifactUsageIndex.Module("org.qa","bridge","1");
        try(var stream=index.incoming(paths,TARGET,List.of(intermediate),10)){
            var edges=stream.toList();
            check(edges.size()==1 && !edges.getFirst().direct() && edges.getFirst().path().equals(pom("root"))
                    && Inputs.json.readTree(edges.getFirst().json()).path("target").path("classifier").stringValue().equals("tests"),
                    "Intermediate GAV reaches all classifiers without marking a direct hit");
        }
        check(stats.getPrepareStatementCount()==3,"Single query per reverse traversal batch");
    }

    private static void locations(JdbcTemplate db,ArtifactUsageIndex index,List<PathVisibility> paths,Statistics stats){
        var visible=new ArrayList<>(paths);
        String old=PREFIX+"/snap/1-SNAPSHOT/snap-1-20260120.123456-1.pom";
        String fresh=old.replace("-1.pom","-2.pom");
        String preferred="qa-index-10";
        for(int i=0;i<=10;i++){
            String repo="qa-index-"+(i<10?"0":"")+i;
            db.update("insert into repos(key,type,policy) values(?,'local','snapshot')",repo);
            insert(db,repo,old,"ok",2,null);
            if(i!=0)visible.add(new PathVisibility(repo,List.of(PREFIX),List.of(),List.of()));
        }
        insert(db,preferred,fresh,"ok",2,null);
        db.update("update artifacts set created=now()+interval '1 second' where repo=? and path=?",preferred,fresh);
        var targets=List.of(MavenCoordinates.of(pom("absent")),MavenCoordinates.of(old),MavenCoordinates.of(pom("bridge")));
        stats.clear();
        var hits=index.locate(visible,targets,preferred);
        check(stats.getPrepareStatementCount()==1 && hits.size()==10,"One descriptor lookup and per-target ninth hit");
        check(hits.getFirst().repo().equals(preferred) && hits.getFirst().path().equals(fresh),"Preferred repo and latest snapshot");
        check(hits.subList(0,9).stream().allMatch(row->row.index()==1) &&
                hits.subList(1,9).stream().map(row->row.repo()).toList().equals(List.of(
                    "qa-index-01","qa-index-02","qa-index-03","qa-index-04","qa-index-05","qa-index-06","qa-index-07","qa-index-08"))
                && hits.getLast().index()==2 && hits.getLast().repo().equals(REPO),"Zero-based target indices and visibility before rank");
    }

    public static void verify(AnnotationConfigApplicationContext context){
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE")))throw new IllegalStateException("QA fixture required");
        var db=context.getBean(JdbcTemplate.class);
        var index=context.getBean(ArtifactUsageIndex.class);
        var worker=context.getBean(PomWorkerControl.class);
        var stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        var tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        var catalog=context.getBean(Catalog.class);
        var paths=PathVisibility.physical(catalog.routes(),catalog.groups,null,SCOPED);
        try{
            worker.setPaused(ACTOR,true);
            throw new AssertionError("Worker control outside transaction");
        }catch(IllegalTransactionStateException expected){ /* requires the administrative transaction */ }
        try(var stream=index.incoming(paths,TARGET,List.of(),1)){
            throw new AssertionError("Reverse lookup outside transaction");
        }catch(IllegalTransactionStateException expected){ /* requires the caller's snapshot */ }
        String events="select action from events where actor=? order by id";
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            check(!worker.paused(),"Initial worker state");
            for(boolean next:List.of(true,true,false,false,true)){
                worker.setPaused(ACTOR,next);
                check(worker.paused()==next,"Read after worker update");
            }
            check(db.queryForList(events,String.class,ACTOR).equals(List.of("PAUSE_INDEX","RESUME_INDEX","PAUSE_INDEX")),
                    "Only worker state changes generate audit events");
            seed(db);
            consumers(index,paths,stats);
            incoming(index,paths,stats);
            locations(db,index,paths,stats);
        });
        check(!worker.paused() && db.queryForList(events,String.class,ACTOR).isEmpty()
                && index.globalCoverage().equals(new Coverage(0,0,0,0)),"Worker, audit and POM rollback");
        System.out.println("Analysis JPA: worker, rollback, coverage, direct and reverse edges, descriptor ranking and query counts passed");
    }
}
