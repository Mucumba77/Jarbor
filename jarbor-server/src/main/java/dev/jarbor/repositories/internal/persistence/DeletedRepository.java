package dev.jarbor.repositories.internal.persistence;

import jakarta.persistence.*;

@Entity
@Table(name="deleted_repos")
class DeletedRepository {
    @Id String key;
    long revision;

    protected DeletedRepository(){}
    DeletedRepository(String key,long revision){
        this.key=key;
        this.revision=revision;
    }
}
