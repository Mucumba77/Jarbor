package dev.jarbor.artifacts.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="trash_batches")
class TrashBatchEntity {
    @Id UUID id;
    String repo,path,actor,action;
    boolean whole,indexed;
    @Column(insertable=false,updatable=false) Instant deleted;

    protected TrashBatchEntity(){}
    TrashBatchEntity(String repo,String path,String actor,String action,boolean whole,boolean indexed){
        this.id=UUID.randomUUID();
        this.repo=repo;
        this.path=path;
        this.actor=actor;
        this.action=action;
        this.whole=whole;
        this.indexed=indexed;
    }
}
