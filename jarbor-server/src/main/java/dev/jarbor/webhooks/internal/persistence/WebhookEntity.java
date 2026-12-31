package dev.jarbor.webhooks.internal.persistence;

import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name="webhooks")
class WebhookEntity {
    @Id UUID id;
    String name;
    String repo;
    String url;
    String certificate;
    String credential;
    boolean enabled;

    protected WebhookEntity(){}
}
