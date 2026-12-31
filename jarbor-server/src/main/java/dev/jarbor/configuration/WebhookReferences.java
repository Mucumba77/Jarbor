package dev.jarbor.configuration;

import java.util.List;

/** Configuration required by existing webhooks, including paused destinations. */
public interface WebhookReferences {
    boolean hasWebhooks();
    /** Referenced certificate profile names, excluding the empty system-trust setting. */
    List<String> certificates();
    List<String> urls();
}
