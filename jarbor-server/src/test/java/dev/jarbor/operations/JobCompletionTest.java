package dev.jarbor.operations;

import dev.jarbor.artifacts.ArtifactRetention;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.operations.internal.persistence.*;
import dev.jarbor.repositories.Catalog;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.*;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class JobCompletionTest {
    private final PlatformTransactionManager manager=mock(PlatformTransactionManager.class);
    private final TransactionTemplate tx=new TransactionTemplate(manager);
    private final Catalog catalog=mock(Catalog.class);
    private final BackupJobStore jobs=mock(BackupJobStore.class);

    @BeforeEach void transactions(){
        when(manager.getTransaction(any())).thenAnswer(call->new SimpleTransactionStatus());
    }

    @Test void pendingCompletionIsBoundedAndResumesWithoutLosingItsCallback(){
        var completion=new JobCompletion(tx);
        var calls=new AtomicInteger();
        doThrow(new TransactionSystemException("Rejected commit")).doThrow(new TransactionSystemException("Again"))
                .doThrow(new TransactionSystemException("Again")).doThrow(new TransactionSystemException("Still down"))
                .doNothing().when(manager).commit(any());
        assertFalse(completion.submit("test",calls::incrementAndGet));
        assertTrue(completion.pending());
        assertEquals(3,calls.get());
        assertThrows(IllegalStateException.class,()->completion.submit("other",()->fail("Overwrote pending job")));
        completion.retry();
        assertTrue(completion.pending());
        assertEquals(4,calls.get());
        completion.retry();
        assertFalse(completion.pending());
        completion.retry();
        assertEquals(5,calls.get());
        verify(manager,times(5)).getTransaction(argThat(definition->
                definition.getPropagationBehavior()==TransactionDefinition.PROPAGATION_REQUIRES_NEW));
    }

    @Test void lostCommitAcknowledgementDoesNotRepeatTheArchiveOrItsAudit() throws Exception {
        var archives=mock(BackupArchive.class);
        var files=mock(BackupFileStore.class);
        var backups=new Backups(mock(IdentityAccess.class),mock(BackupPolicyStore.class),files,jobs,catalog,archives,tx);
        var admin=new Access.User("tester","admin","","",null,UUID.randomUUID(),null);
        var id=UUID.randomUUID();
        var archive=UUID.randomUUID();
        when(jobs.findJobById(any())).thenReturn(new BackupJobStore.Job(id,"create",archive,"running",
                Instant.now(),null,"","",false));
        when(archives.create(archive,false)).thenReturn(new BackupArchive.Index(archive,Instant.now().toString(),
                false,100,1,1,"a".repeat(64)));
        // The job was committed. Repeating the conditional update must affect zero rows.
        when(jobs.finish(eq(id),eq("success"),anyString(),eq(""))).thenReturn(1,0);
        doNothing().doThrow(new TransactionSystemException("Lost acknowledgement")).doNothing()
                .when(manager).commit(any());
        try{backups.create(admin);}
        finally{backups.close();}
        verify(archives).create(archive,false);
        verify(jobs,times(2)).finish(eq(id),eq("success"),anyString(),eq(""));
        verify(catalog).log("tester","BACKUP","",archive.toString());
    }

    @Test void recoveryAuditsOnlyInterruptedBackupsAndDoesNotTouchFiles(){
        var archives=mock(BackupArchive.class);
        var backups=new Backups(null,null,null,jobs,catalog,archives,tx);
        var archive=UUID.randomUUID();
        when(jobs.lockInterrupted()).thenReturn(List.of(archive)).thenReturn(List.of());
        when(jobs.recover()).thenReturn(1);
        try{
            backups.recover();
            backups.recover();
        }finally{backups.close();}
        verify(jobs).recover();
        verify(catalog).log("Jarbor","BACKUP_FAILED","",archive.toString());
        verifyNoInteractions(archives);
    }

    @Test void idleAutomaticCleanupUpdatesTheScheduleWithoutEmittingAnAudit(){
        var policies=mock(StoragePolicyStore.class);
        var maintenance=mock(MaintenanceStore.class);
        var observations=mock(ObservationStore.class);
        var retention=mock(ArtifactRetention.class);
        var now=Instant.now();
        var policy=new StoragePolicyStore.Policy(UUID.randomUUID(),UUID.randomUUID(),true,30,7,
                "hourly","04:00",0,now,null,"",now);
        when(policies.current()).thenReturn(policy);
        when(policies.due(any())).thenReturn(Optional.of(policy));
        when(policies.advance(eq(policy.revision()),eq(now),any())).thenReturn(1);
        when(retention.plan(eq(""),eq(30),any())).thenReturn(new ArtifactRetention.Plan(0,0,0,List.of(),new TreeMap<>()));
        when(maintenance.finish(any(),eq("success"),anyString())).thenReturn(1);
        var cleanup=new Cleanup(null,policies,observations,maintenance,jobs,catalog,new StorageGate(),
                mock(ObjectFiles.class),tx,retention);
        cleanup.run();
        verify(maintenance).finish(any(),eq("success"),anyString());
        verify(policies).recordRun(anyString(),eq(false));
        verifyNoInteractions(catalog);
    }

    @Test void retryDoesNotRepeatAnUnlinkOrAdmitAnotherCleanup() throws Exception {
        var policies=mock(StoragePolicyStore.class);
        var maintenance=mock(MaintenanceStore.class);
        var observations=mock(ObservationStore.class);
        var files=mock(ObjectFiles.class);
        var now=Instant.now();
        var hash="a".repeat(64);
        when(policies.current()).thenReturn(new StoragePolicyStore.Policy(UUID.randomUUID(),UUID.randomUUID(),true,0,1,
                "hourly","04:00",0,null,null,"",now));
        when(observations.observations()).thenAnswer(call->new HashMap<>(Map.of(hash,now.minusSeconds(86401))));
        doAnswer(call->{call.getArgument(0,ObjectFiles.Visitor.class).accept(hash,123);return null;}).when(files).scan(any());
        when(maintenance.finish(any(),eq("success"),anyString())).thenReturn(1);
        var cleanup=new Cleanup(mock(IdentityAccess.class),policies,observations,maintenance,jobs,catalog,
                new StorageGate(),files,tx,mock(ArtifactRetention.class));
        var admin=new Access.User("tester","admin","","",null,UUID.randomUUID(),null);
        var selection=new Cleanup.Selection("orphans","",0);
        var preview=cleanup.plan(selection,admin.receiptOwner()).preview();
        assertEquals(1,preview.objects());
        var rejected=new TransactionSystemException("Rejected completion");
        doNothing().doThrow(rejected).doThrow(rejected).doThrow(rejected).doNothing().when(manager).commit(any());
        for(int i=0;i<2;i++){
            var error=assertThrows(ResponseStatusException.class,()->cleanup.apply(admin,selection,preview.revision()));
            assertEquals(503,error.getStatusCode().value());
        }
        cleanup.retryCompletion();
        cleanup.retryCompletion();
        verify(maintenance).beginCleanup(any(),eq("orphans"),eq(false),anyString());
        verify(maintenance,times(4)).finish(any(),eq("success"),anyString());
        verify(files).remove(hash,123);
    }

    @Test void interruptedCleanupIsReportedOnceWithoutReplayingFileOperations(){
        var policies=mock(StoragePolicyStore.class);
        var maintenance=mock(MaintenanceStore.class);
        var files=mock(ObjectFiles.class);
        var interrupted=mock(MaintenanceStore.Interrupted.class);
        var id=UUID.randomUUID();
        when(interrupted.getId()).thenReturn(id);
        when(interrupted.getScheduled()).thenReturn(true);
        when(maintenance.interruptCleanup(anyString())).thenReturn(List.of(interrupted)).thenReturn(List.of());
        when(policies.current()).thenReturn(new StoragePolicyStore.Policy(UUID.randomUUID(),UUID.randomUUID(),true,0,1,
                "hourly","04:00",0,null,null,"",Instant.now()));
        var cleanup=new Cleanup(null,policies,null,maintenance,jobs,catalog,new StorageGate(),files,tx,null);
        cleanup.resume();
        cleanup.resume();
        verify(catalog).log(eq("Jarbor"),eq("CLEANUP"),eq(""),contains(id.toString()));
        verify(policies).recordRun(anyString(),eq(true));
        verifyNoInteractions(files);
    }
}
