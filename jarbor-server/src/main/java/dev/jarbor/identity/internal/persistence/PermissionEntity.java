package dev.jarbor.identity.internal.persistence;

import jakarta.persistence.*;
import dev.jarbor.identity.Rights;
import java.util.UUID;

@Entity
@Table(name="permissions")
class PermissionEntity {
    @Id UUID id;
    String username;
    @Column(name="group_name") String groupName;
    String repo,prefix,level;

    protected PermissionEntity(){}
    PermissionEntity(Rights.Rule rule){
        id=rule.id();
        if("user".equals(rule.subjectType()))username=rule.subject();
        else groupName=rule.subject();
        repo=rule.repo();
        prefix=rule.prefix();
        level=rule.level();
    }
    Rights.Rule rule(){
        return new Rights.Rule(id,username==null?"group":"user",username==null?groupName:username,repo,prefix,level);
    }
}
