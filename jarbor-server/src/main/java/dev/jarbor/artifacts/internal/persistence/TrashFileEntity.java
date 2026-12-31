package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.artifacts.Storage;
import jakarta.persistence.*;
import java.io.Serializable;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name="trash_files")
@IdClass(TrashFileEntity.Key.class)
class TrashFileEntity {
    public record Key(UUID batch,String path) implements Serializable {}
    @Id UUID batch;
    @Id String path;
    long size;
    String sha256,sha1,md5,sha512;
    Instant created;
    @JdbcTypeCode(SqlTypes.JSON) String properties;
    @Column(name="property_revision") UUID propertyRevision;

    protected TrashFileEntity(){}
    TrashFileEntity(UUID batch,Storage.Item item){
        this.batch=batch;
        path=item.path();
        size=item.size();
        sha256=item.sha256();
        sha1=item.sha1();
        md5=item.md5();
        sha512=item.sha512();
        created=item.created();
        properties=item.propertyJson();
        propertyRevision=item.propertyRevision();
    }

    Storage.Item item(String repo){
        return new Storage.Item(repo,path,size,sha256,sha1,md5,sha512,created,properties,propertyRevision);
    }
}
