package dev.jarbor.configuration.internal.persistence;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.Immutable;

/** Only Flyway and the offline restore write installation steps. */
@Entity
@Immutable
@Table(name="depot_setup")
class SetupEntity {
    @Id String step;

    protected SetupEntity(){}
}
