package dev.jarbor.audit.internal.persistence;

import dev.jarbor.shared.AuditTrail;
import dev.jarbor.audit.PurgeAudit;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.*;

@Repository
public class AuditPersistence implements AuditTrail,PurgeAudit {
    private final AuditStore events;
    AuditPersistence(AuditStore events){this.events=events;}

    // Join the caller's transaction, or commit a standalone report from a background task.
    @Override @Transactional
    public void log(String actor,String action,String repo,String path){
        events.save(new AuditEvent(actor,action,repo,path));
    }

    @Override @Transactional(propagation=Propagation.MANDATORY)
    public int logPurge(String actor,String repo,int days){
        return events.appendPurges(actor,repo,Math.multiplyExact(days,-24));
    }
}
