package dev.jarbor.configuration.internal.persistence;

import jakarta.persistence.*;
import org.hibernate.annotations.Immutable;

/** Minimum audit projection required to resolve an interrupted settings write before starting the server. */
@Entity
@Immutable
@Table(name="events")
class RecoveryReceipt {
    @Id Long id;
    String action,repo,path,actor;

    protected RecoveryReceipt(){}
}
