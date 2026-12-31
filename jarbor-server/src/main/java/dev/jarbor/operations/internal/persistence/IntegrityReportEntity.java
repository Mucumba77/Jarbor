package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name="integrity_report")
class IntegrityReportEntity {
    @Id boolean singleton;
    boolean scheduled;
    @JdbcTypeCode(SqlTypes.JSON) String report;

    protected IntegrityReportEntity(){}
}
