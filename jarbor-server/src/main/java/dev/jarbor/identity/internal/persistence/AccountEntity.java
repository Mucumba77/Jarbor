package dev.jarbor.identity.internal.persistence;

import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name="accounts")
class AccountEntity {
    @Id String username;
    String role;
    UUID revision;
    @Column(name="password_hash") String passwordHash;

    protected AccountEntity(){}
    AccountEntity(String username,String role,UUID revision,String passwordHash){
        this.username=username;
        this.role=role;
        this.revision=revision;
        this.passwordHash=passwordHash;
    }
}
