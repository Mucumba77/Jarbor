package dev.jarbor.identity.internal.persistence;

import jakarta.persistence.*;

@Entity
@Table(name="user_groups")
class GroupEntity {
    @Id String name;
    String description;
    long revision;

    protected GroupEntity(){}
    GroupEntity(String name,String description,long revision){
        this.name=name;
        this.description=description;
        this.revision=revision;
    }
}
