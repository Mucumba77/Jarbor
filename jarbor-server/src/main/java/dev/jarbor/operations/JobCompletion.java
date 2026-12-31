package dev.jarbor.operations;

import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * One outstanding database completion per serial worker. Never enqueue file operations.
 * The callback must condition its audit on the transition from running, since the connection
 * can fail after PostgreSQL commits but before the caller receives the acknowledgement.
 */
final class JobCompletion {
    private static final Logger log=LoggerFactory.getLogger(JobCompletion.class);
    private final TransactionTemplate tx;
    private volatile Runnable pending;

    JobCompletion(TransactionTemplate template){
        tx=new TransactionTemplate(Objects.requireNonNull(template.getTransactionManager()));
        tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    // Admission must not wait for a database retry while holding the storage gate.
    boolean pending(){return pending!=null;}

    synchronized boolean submit(String operation,Runnable update){
        if(pending!=null)throw new IllegalStateException("Ein Auftragsabschluss steht bereits aus.");
        pending=update;
        for(int i=1;i<=3;i++){
            try{
                attempt();
                return true;
            }catch(RuntimeException failure){
                if(i==3)log.error("Abschluss für {} ausstehend ({}). Erneuter Versuch ohne Dateioperationen.",
                        operation,failure.getClass().getSimpleName());
            }
        }
        return false;
    }

    synchronized void retry(){
        if(pending==null)return;
        try{attempt();}
        catch(RuntimeException failure){
            // A prolonged outage must not fill the server log with one stack trace per tick.
            log.debug("Auftragsabschluss weiterhin ausstehend ({})",failure.getClass().getSimpleName());
        }
    }

    private void attempt(){
        tx.executeWithoutResult(status->pending.run());
        pending=null;
    }
}
