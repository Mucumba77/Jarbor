package dev.jarbor.builds.internal.persistence;

import jakarta.persistence.*;
import java.util.UUID;
import java.time.Instant;
import org.hibernate.annotations.Generated;

@Entity
@Table(name="build_promotions")
class PromotionEntity {
    @Id @GeneratedValue(strategy=GenerationType.UUID) UUID id;
    @Column(name="build_id",updatable=false) UUID buildId;
    @Column(updatable=false) String target;
    @Column(name="instance_id",updatable=false) UUID instance;
    @Column(updatable=false) String actor;
    @Generated @Column(insertable=false,updatable=false) Instant created;
    @Column(updatable=false) int files;
    @Column(updatable=false) long bytes;

    PromotionEntity(UUID build,String target,UUID instance,String actor,int files,long bytes){
        buildId=build;
        this.target=target;
        this.instance=instance;
        this.actor=actor;
        this.files=files;
        this.bytes=bytes;
    }

    protected PromotionEntity(){}
}
