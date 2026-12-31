package dev.jarbor.builds.internal.persistence;

import jakarta.persistence.*;
import java.util.UUID;
import org.hibernate.annotations.Immutable;
import java.time.Instant;

@Entity
@Immutable
@Table(name="builds")
class BuildEntity {
    @Id UUID id;
    String name;
    String number;
    Instant created;
    String actor;

    protected BuildEntity(){}
}
