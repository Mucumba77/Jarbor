package dev.jarbor.configuration;

import dev.jarbor.configuration.internal.persistence.SetupStore;
import dev.jarbor.configuration.internal.persistence.SettingsEvidence;
import dev.jarbor.shared.AccountPrincipal;
import dev.jarbor.shared.AuditTrail;
import java.io.IOException;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.transaction.*;
import org.springframework.transaction.support.SimpleTransactionStatus;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SettingsCommitTest {
    @TempDir Path data;

    @Test void confirmedLostReplyReturnsOriginalResultWithoutSecondWrite() throws Exception {
        var config=new InstanceConfig(data,Map.of());
        var user=mock(AccountPrincipal.class);
        when(user.getName()).thenReturn("admin");
        var manager=mock(PlatformTransactionManager.class);
        when(manager.getTransaction(any())).thenAnswer(call->new SimpleTransactionStatus());
        doThrow(new TransactionSystemException("Lost commit reply")).doNothing().when(manager).commit(any());
        var store=mock(SetupStore.class);
        String revision=UUID.randomUUID().toString();
        UUID marker=UUID.randomUUID();
        Files.writeString(Files.createDirectory(data.resolve("objects")).resolve(".depot-store"),marker.toString());
        var evidence=mock(SettingsEvidence.class);
        when(evidence.boundTo(marker)).thenReturn(true);
        when(evidence.confirmed(revision,"admin")).thenReturn(true);
        var audit=mock(AuditTrail.class);
        var service=new SettingsCommit(config,mock(SettingsAccess.class),store,evidence,audit,manager);
        var change=new InstanceConfig.Entry(revision,Instant.now().toString(),"admin",List.of("DEPOT_SCAN_DAYS"),
                new InstanceConfig.State(Map.of("DEPOT_SCAN_DAYS","12"),Map.of(),""));
        assertEquals("saved",service.apply(user,"initial",change,()->"saved"));
        verify(audit).log("admin","SETTINGS","",revision);
        var ordered=inOrder(store,evidence);
        ordered.verify(store,times(2)).lockSettings();
        ordered.verify(evidence).boundTo(marker);
        ordered.verify(evidence).confirmed(revision,"admin");
        assertFalse(config.hasPending());
        assertEquals("12",new InstanceConfig(data,Map.of()).properties().get("depot.scan-days"));
    }

    @Test void missingReceiptInAnotherDatabaseCannotDiscardPreparedRevision() throws IOException {
        var config=new InstanceConfig(data,Map.of());
        var user=mock(AccountPrincipal.class);
        var manager=mock(PlatformTransactionManager.class);
        when(manager.getTransaction(any())).thenAnswer(call->new SimpleTransactionStatus());
        doThrow(new TransactionSystemException("Uncertain commit")).doNothing().when(manager).commit(any());
        var store=mock(SetupStore.class);
        Files.writeString(Files.createDirectory(data.resolve("objects")).resolve(".depot-store"),UUID.randomUUID().toString());
        var evidence=mock(SettingsEvidence.class);
        var service=new SettingsCommit(config,mock(SettingsAccess.class),store,evidence,mock(AuditTrail.class),manager);
        var change=new InstanceConfig.Entry(UUID.randomUUID().toString(),Instant.now().toString(),"admin",
                List.of("DEPOT_SCAN_DAYS"),new InstanceConfig.State(Map.of("DEPOT_SCAN_DAYS","12"),Map.of(),""));
        assertThrows(TransactionSystemException.class,()->service.apply(user,"initial",change,()->"saved"));
        verify(evidence).boundTo(any());
        verify(evidence,never()).confirmed(any(),any());
        assertTrue(config.hasPending());
        assertTrue(Files.notExists(data.resolve("settings.json")));
    }

    @Test void interruptedSaveCannotInitializeAnEmptyReplacementCluster(){
        assertThrows(IOException.class,()->new LocalDatabase(data).startExisting());
        assertTrue(Files.notExists(data.resolve("postgres")));
        assertTrue(Files.notExists(data.resolve("postgres.secret")));
    }
}
