package dev.jarbor.audit.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import org.hibernate.annotations.Immutable;

@Entity
@Immutable
@Table(name="events")
class AuditEvent {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY)
    Long id;
    // PostgreSQL assigns the transaction time, including on legacy and restored databases.
    @Column(insertable=false,updatable=false)
    Instant time;
    String actor;
    String action;
    String repo;
    String path;

    protected AuditEvent(){}
    AuditEvent(String actor,String action,String repo,String path){
        this.actor=actor;
        this.action=action;
        this.repo=repo;
        this.path=path;
    }
}
