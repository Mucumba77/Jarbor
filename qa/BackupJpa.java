package dev.jarbor.operations;

import dev.jarbor.operations.internal.persistence.BackupFileStore;
import dev.jarbor.operations.internal.persistence.BackupJobStore;
import dev.jarbor.operations.internal.persistence.BackupPolicyStore;
import java.time.Instant;
import java.util.UUID;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/** Backup scheduling, verification and restart in an isolated Flyway fixture. */
public final class BackupJpa {
    private static void check(boolean ok,String message){
        if(!ok) throw new AssertionError(message);
    }

    public static void verify(AnnotationConfigApplicationContext context){
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE")))throw new IllegalStateException("QA fixture required");
        var jobs=context.getBean(BackupJobStore.class);
        var files=context.getBean(BackupFileStore.class);
        var policy=context.getBean(BackupPolicyStore.class);
        var db=context.getBean(JdbcTemplate.class);
        var manager=context.getBean(JpaTransactionManager.class);
        var tx=new TransactionTemplate(manager);
        var peer=new TransactionTemplate(manager);
        peer.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        var initial=policy.current();
        var archive=UUID.randomUUID();
        var id=new UUID(0,102); // Same timestamp, ordered after the 101 interrupted jobs.
        String hash="a".repeat(64);
        check(!policy.due() && initial.nextRun()==null && !jobs.running() && files.known().isEmpty(),"Fresh policy");
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            Instant now=policy.databaseTime();
            var revision=UUID.randomUUID();
            check(policy.schedule("01:21",now,revision,initial.revision().toString())==1 &&
                    policy.schedule("02:00",null,UUID.randomUUID(),initial.revision().toString())==0,
                    "Optimistic schedule conflict");
            check(policy.due() && policy.lockDue().orElseThrow().equals("01:21"),"Claim slot at exact deadline");
            peer.executeWithoutResult(other->check(db.queryForList(
                    "select daily from backup_policy for update skip locked",String.class).isEmpty(),
                    "Concurrent claimant must not acquire the reserved slot"));
            policy.advance(now.plusSeconds(86400));
            check(!policy.due() && policy.lockDue().isEmpty() && policy.current().revision().equals(revision),
                    "Consume slot without editing revision");
            jobs.start(id,"create",archive,true);
            var active=jobs.findJobById(id);
            check(jobs.running() && active.started().equals(now) && active.scheduled() && active.finished()==null &&
                    active.backupId().equals(archive) && active.status().equals("running"),"Database job defaults");
            peer.executeWithoutResult(other->check(!jobs.running() && initial.equals(policy.current()),
                    "Job and next slot not visible before commit"));
            check(jobs.finish(id,"success","done","")==1 && !jobs.running() && jobs.recover()==0,
                    "Successful job not recovered");
            check(jobs.finish(id,"failed","late","")==0 && jobs.findJobById(id).message().equals("done"),
                    "Terminal status is stable");
            for(int n=0;n<101;n++)jobs.start(new UUID(0,n+1),"verify",archive,false);
            var interrupted=jobs.lockInterrupted();
            check(interrupted.size()==101 && interrupted.stream().allMatch(archive::equals),
                    "Preserve all interrupted jobs even when they share an archive");
            check(jobs.recover()==101 && !jobs.running() && jobs.recover()==0,"Recover interrupted jobs once");
            var history=jobs.findTop100ByOrderByStartedDescIdAsc();
            check(history.size()==100 && history.getFirst().id().equals(new UUID(0,1)) &&
                    history.getLast().id().equals(new UUID(0,100)) && history.stream().allMatch(
                        job->job.status().equals("failed") && job.finished().equals(now)),"Newest 100 and tie order");
            check(files.register(archive,now,true,200,4,7,hash)==1 && files.findByIdAndValidTrueAndVerifiedIsNotNull(archive).isEmpty(),
                    "Unverified pair");
            check(files.verify(archive,true)==1 && files.register(archive,now,false,1,1,1,"b".repeat(64))==0,
                    "Rediscovery cannot change verification");
            var saved=files.findByIdAndValidTrueAndVerifiedIsNotNull(archive).orElseThrow();
            check(saved.sha256().equals(hash) && saved.scheduled() && saved.bytes()==200 && saved.verified().equals(now),
                    "Digest and metadata pinned");
            files.verify(archive,false);
            check(files.findByIdAndValidTrueAndVerifiedIsNotNull(archive).isEmpty() &&
                    Boolean.FALSE.equals(files.findArchiveById(archive).orElseThrow().valid()),"Failed verification blocks repair");
        });
        check(policy.current().equals(initial) && jobs.findTop100ByOrderByStartedDescIdAsc().isEmpty()
                && files.known().isEmpty(),"Backup transaction rollback");
        // A committed row is required: uncommitted inserts are invisible to the other connection even without a lock.
        var probe=UUID.randomUUID();
        try{
            tx.executeWithoutResult(status->jobs.start(probe,"verify",archive,false));
            tx.executeWithoutResult(status->{
                check(jobs.lockInterrupted().equals(java.util.List.of(archive)),"Lock the interrupted backup");
                peer.executeWithoutResult(other->check(db.queryForList(
                        "select id from backup_jobs where id=? for share skip locked",UUID.class,probe).isEmpty(),
                        "Concurrent reader must respect the backup recovery lock"));
            });
            check(db.queryForList("select id from backup_jobs where id=? for share skip locked",UUID.class,probe)
                    .equals(java.util.List.of(probe)),"Backup recovery lock released at commit");
        }finally{db.update("delete from backup_jobs where id=?",probe);}
        System.out.println("Backup JPA: deadlines, locks, revisions, jobs, interrupted runs, pinned digests and rollback passed");
    }
}
