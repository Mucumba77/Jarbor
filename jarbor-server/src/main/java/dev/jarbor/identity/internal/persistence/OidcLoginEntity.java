package dev.jarbor.identity.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="oidc_logins")
class OidcLoginEntity {
    @Id String principal;
    UUID revision;
    Instant expires;
    @Column(name="groups_csv") String groups;

    protected OidcLoginEntity(){}
    OidcLoginEntity(String principal,UUID revision,Instant expires,String groups){
        this.principal=principal;
        this.revision=revision;
        this.expires=expires;
        this.groups=groups;
    }
}
