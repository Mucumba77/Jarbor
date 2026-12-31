package dev.jarbor.configuration;

import dev.jarbor.configuration.internal.persistence.SetupStore;
import dev.jarbor.configuration.internal.persistence.SettingsEvidence;
import dev.jarbor.configuration.internal.persistence.SettingsRecovery;
import dev.jarbor.shared.AccountPrincipal;
import dev.jarbor.shared.AuditTrail;
import java.io.IOException;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.INTERNAL_SERVER_ERROR;

@Service
class SettingsCommit {
    private final InstanceConfig config;
    private final SettingsAccess identities;
    private final SetupStore store;
    private final SettingsEvidence evidence;
    private final AuditTrail audit;
    private final TransactionTemplate tx;

    SettingsCommit(InstanceConfig config,SettingsAccess identities,SetupStore store,SettingsEvidence evidence,AuditTrail audit,
                   PlatformTransactionManager manager){
        this.config=config;
        this.identities=identities;
        this.store=store;
        this.evidence=evidence;
        this.audit=audit;
        tx=new TransactionTemplate(manager);
        tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }

    // Keep readers and competing tickets outside the commit-to-rename window.
    <T> T apply(AccountPrincipal user,String previous,InstanceConfig.Entry entry,Supplier<T> validation){
        synchronized(config){
            try{
                if(config.hasPending())resolve();
                var result=new AtomicReference<T>();
                try{
                    tx.executeWithoutResult(status->{
                        identities.lockAdmin(user);
                        store.lockSettings();
                        result.set(validation.get());
                        try{config.prepare(previous,entry);}
                        catch(IOException e){throw failure(e);}
                        audit.log(user.getName(),"SETTINGS","",entry.revision());
                        if(status.isRollbackOnly())throw new IllegalStateException("Einstellungen zurückgerollt.");
                    });
                }catch(RuntimeException failure){
                    // A connection error can mean either rollback or a lost commit reply.
                    // If the database is unavailable, retain the file for the next start.
                    try{
                        if(config.hasPending()){
                            resolve();
                            if(config.entries().getFirst().revision().equals(entry.revision()))return result.get();
                        }
                    }
                    catch(IOException|RuntimeException uncertain){failure.addSuppressed(uncertain);}
                    throw failure;
                }
                config.reconcile((id,actor)->{
                    if(!entry.revision().equals(id) || !entry.actor().equals(actor))
                        throw new IOException("Abweichende Einstellungsrevision.");
                    return true;
                });
                return result.get();
            }catch(IOException e){throw failure(e);}
        }
    }

    private void resolve() throws IOException {
        config.reconcile((id,actor)->SettingsRecovery.confirmed(config.dataDirectory(),store,evidence,tx,id,actor));
    }

    private static ResponseStatusException failure(IOException cause){
        return new ResponseStatusException(INTERNAL_SERVER_ERROR,"Konfiguration konnte nicht gespeichert werden.",cause);
    }
}
