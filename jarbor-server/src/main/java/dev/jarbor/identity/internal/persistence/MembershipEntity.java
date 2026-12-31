package dev.jarbor.identity.internal.persistence;

import jakarta.persistence.*;

@Entity
@Table(name="memberships")
class MembershipEntity {
    @Embeddable
    record Key(@Column(name="group_name") String groupName,String username){}

    @EmbeddedId Key id;

    protected MembershipEntity(){}
    MembershipEntity(String groupName,String username){id=new Key(groupName,username);}
}
