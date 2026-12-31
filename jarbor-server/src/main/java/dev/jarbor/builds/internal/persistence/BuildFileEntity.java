package dev.jarbor.builds.internal.persistence;

import jakarta.persistence.*;
import java.io.Serializable;
import java.util.UUID;
import org.hibernate.annotations.Immutable;

@Entity
@Immutable
@Table(name="build_files")
@IdClass(BuildFileEntity.Key.class)
class BuildFileEntity {
    public record Key(UUID buildId,int position) implements Serializable {}

    @Id @Column(name="build_id") UUID buildId;
    @Id int position;
    boolean dependency;
    String module;
    String repo;
    @Column(name="instance_id") UUID instance;
    String path;
    String sha256;
    long size;

    BuildFileEntity(UUID build,int index,BuildQueries.File file){
        buildId=build;
        position=index;
        dependency=file.dependency();
        module=file.module();
        repo=file.repo();
        instance=file.instance();
        path=file.path();
        sha256=file.sha256();
        size=file.size();
    }

    protected BuildFileEntity(){}
}
