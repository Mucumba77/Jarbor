package dev.jarbor.identity.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="tokens")
class TokenEntity {
    @Id UUID id;
    String name,role,repo,prefix,owner,digest;
    Instant expires;

    protected TokenEntity(){}
    TokenEntity(IdentityPersistence.TokenView token,String digest,Instant expires){
        id=token.id();
        name=token.name();
        role=token.role();
        repo=token.repo();
        prefix=token.prefix();
        owner=token.owner();
        this.digest=digest;
        this.expires=expires;
    }
}
