package dev.jarbor.audit;

import dev.jarbor.shared.AuditTrail;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import jakarta.persistence.EntityManagerFactory;
import java.sql.Timestamp;
import java.util.*;
import org.hibernate.SessionFactory;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.LinkedMultiValueMap;
import tools.jackson.databind.json.JsonMapper;

/** PostgreSQL contract of the audit module in OrphanRetention's disposable cluster. */
public final class AuditJpa {
    private static final String ACTOR="qa-audit",REPO="libs-release-local",PATH="com/firma/one.jar";
    private static final long RESTORED_ID=1L<<53;

    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private static void cursor(AuditHistory history,Access.User admin){
        var json=JsonMapper.builder().build();
        var params=new LinkedMultiValueMap<String,String>();
        params.set("limit","1");
        params.set("actor",ACTOR);
        params.set("path",PATH);
        for(int i=3;i>0;i--){
            var data=json.readTree(json.writeValueAsBytes(history.list(admin,params)));
            var id=Long.toString(RESTORED_ID+i);
            var items=data.path("items");
            check(items.size()==1 && items.path(0).path("id").isString()
                    && items.path(0).path("id").stringValue().equals(id),"Lossy event ID");
            var next=data.path("next");
            check(i==1?next.isNull():next.isString() && id.equals(next.stringValue()),"Lossy cursor");
            params.set("before",id);
        }
    }

    public static void verify(AnnotationConfigApplicationContext context){
        var db=context.getBean(JdbcTemplate.class);
        var audit=context.getBean(AuditTrail.class);
        var purge=context.getBean(PurgeAudit.class);
        var history=context.getBean(AuditHistory.class);
        var stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        var tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        var admin=new Access.User(ACTOR,"admin","","",new Rights("admin",List.of()),UUID.randomUUID(),null);
        var actorIds="select id from events where actor=? order by id";
        var previous=db.queryForObject("select last_value from events_id_seq",Long.class);
        // As in BackupData, the sequence may have been reset outside Hibernate. setval is not transactional.
        db.queryForObject("select setval('events_id_seq',?)",Long.class,RESTORED_ID);
        try{
            audit.log(ACTOR,"UPLOAD",REPO,PATH);
            check(db.queryForList(actorIds,Long.class,ACTOR).equals(List.of(RESTORED_ID+1)),"Standalone commit or sequence");
            tx.executeWithoutResult(status->{
                status.setRollbackOnly();
                var now=db.queryForObject("select current_timestamp",Timestamp.class).toInstant();
                audit.log(ACTOR,"RESTORE",REPO,PATH);
                audit.log(ACTOR,"PROPERTIES",REPO,PATH);
                check(db.queryForList(actorIds,Long.class,ACTOR).equals(List.of(RESTORED_ID+1,RESTORED_ID+2,RESTORED_ID+3)),
                        "JDBC must see the inserts before commit");
                cursor(history,admin);
                stats.clear();
                var origin=history.origin(REPO,PATH);
                check(origin.actor().equals(ACTOR) && origin.action().equals("RESTORE") && stats.getPrepareStatementCount()==1,
                        "Origin must ignore later property changes");
                var missing=history.origin(REPO,PATH+".missing");
                check(missing.actor().isEmpty() && missing.action().isEmpty(),"Missing origin");

                // Equal transaction timestamps force the ID to determine the exact order and page boundary.
                for(int i=0;i<61;i++)audit.log(ACTOR,"UPLOAD",REPO,PATH+i);
                stats.clear();
                var recent=history.recent(admin);
                check(recent.size()==60 && stats.getPrepareStatementCount()==1,"Overview limit or query count");
                for(int i=0;i<60;i++)check(recent.get(i).equals(new AuditHistory.Recent(now,ACTOR,"UPLOAD",REPO,PATH+(60-i))),
                        "Transaction timestamp or ID order at "+i);
            });
            check(db.queryForList(actorIds,Long.class,ACTOR).equals(List.of(RESTORED_ID+1)),"Audit rollback");

            tx.executeWithoutResult(status->{
                status.setRollbackOnly();
                db.update("""
                        update repos set settings='{"includes":["com"],"excludes":["com.blocked"]}'
                        where key='central-proxy'
                        """);
                var reader=new Access.User("reader","read","","",new Rights("read",List.of()),UUID.randomUUID(),null);
                // com.firma is private in the QA catalog. Its sibling must still be readable.
                for(String path:List.of("com/firma2/visible.jar","com/firma/hidden.jar","com/blocked","org/hidden.jar"))
                    audit.log(ACTOR,"CACHE","central-proxy",path);
                audit.log(ACTOR,"CACHE","maven-public","com/virtual.jar");
                for(int i=0;i<70;i++)audit.log(ACTOR,"CREATE_TOKEN","","hidden"+i);
                stats.clear();
                var visible=history.recent(reader);
                check(stats.getPrepareStatementCount()==2,"Expected a route projection and one filtered query");
                check(visible.stream().filter(e->e.actor().equals(ACTOR)).map(AuditHistory.Recent::path).toList()
                        .equals(List.of("com/firma2/visible.jar",PATH)),"Remote filters or limit before visibility");
            });

            try{
                purge.logPurge(ACTOR,REPO,7);
                throw new AssertionError("PURGE outside transaction");
            }catch(IllegalTransactionStateException expected){ /* requires the caller's transaction */ }
            tx.executeWithoutResult(status->{
                status.setRollbackOnly();
                db.update("""
                        insert into trash_batches(id,repo,path,actor,deleted,action,whole,indexed)
                        select gen_random_uuid(),repo,path,'original',now()-interval '168 hours'+delay,'delete',false,false
                        from (values ('libs-release-local','due',interval '0'),
                                     ('libs-release-local','older',interval '-1 hour'),
                                     ('libs-release-local','early',interval '1 microsecond'),
                                     ('libs-snapshot-local','elsewhere',interval '0')) as batches(repo,path,delay)
                        """);
                stats.clear();
                check(purge.logPurge(ACTOR,REPO,7)==2 && stats.getPrepareStatementCount()==1,"Single bulk insert");
                check(db.queryForList("select path from events where action='PURGE' and actor=? and repo=? order by path",
                        String.class,ACTOR,REPO).equals(List.of("due","older")),"Purge cutoff or actor");
                check(purge.logPurge(ACTOR,"",7)==3,"All repositories with identical cutoff");
            });
            check(db.queryForList(actorIds,Long.class,ACTOR).equals(List.of(RESTORED_ID+1)),"Bulk audit rollback");
        }finally{
            db.update("delete from events where actor=?",ACTOR);
            db.queryForObject("select setval('events_id_seq',?)",Long.class,previous);
        }
        System.out.println("Audit JPA: restored sequence, commit, rollback, timestamps, order, origin, query counts and purge passed");
    }
}
