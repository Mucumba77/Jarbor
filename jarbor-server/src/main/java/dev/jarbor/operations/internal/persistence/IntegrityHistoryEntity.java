package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name="integrity_history")
class IntegrityHistoryEntity {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) long position;
    UUID id;
    boolean scheduled;
    @JdbcTypeCode(SqlTypes.JSON) String report;

    protected IntegrityHistoryEntity(){}
}
