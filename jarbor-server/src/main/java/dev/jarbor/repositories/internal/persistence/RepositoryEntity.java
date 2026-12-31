package dev.jarbor.repositories.internal.persistence;

import dev.jarbor.shared.Inputs;
import dev.jarbor.repositories.Catalog;
import jakarta.persistence.*;
import java.util.UUID;
import org.hibernate.annotations.DynamicUpdate;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name="repos")
@DynamicUpdate
class RepositoryEntity {
    @Id String key;
    @Column(updatable=false) String type;
    String policy;
    String url;
    String members;
    boolean offline;
    boolean enabled;
    @JdbcTypeCode(SqlTypes.JSON) String settings;
    String credential;
    @Column(name="instance_id",updatable=false) UUID instanceId;
    @Column(name="quota_bytes") long quotaBytes;
    @Column(name="quota_revision") UUID quotaRevision;
    // Configuration and quota have independent concurrency tokens. A no-op edit
    // also advances the configuration revision, so dirty checking alone is insufficient.
    long revision;

    protected RepositoryEntity(){}

    RepositoryEntity(Catalog.Repo draft,long previousRevision){
        key=draft.key();
        type=draft.type();
        instanceId=UUID.randomUUID();
        quotaRevision=UUID.randomUUID();
        revision=previousRevision;
        edit(draft);
    }

    void edit(Catalog.Repo draft){
        policy=draft.policy();
        url=draft.url();
        members=String.join(",",draft.members());
        offline=draft.offline();
        enabled=draft.enabled();
        settings=Inputs.json.valueToTree(draft.options()).toString();
        credential=draft.credential();
        revision=Math.incrementExact(revision);
    }
}
