package dev.jarbor.webhooks.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="webhook_events")
class WebhookEventEntity {
    @Id UUID id;
    UUID hook;
    String kind;
    String path;
    Instant created;
    String payload;
    String state;
    int attempts;
    Instant due;
    UUID lease;
    Integer status;
    String error;

    protected WebhookEventEntity(){}
}
