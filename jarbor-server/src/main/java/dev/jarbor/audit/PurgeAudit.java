package dev.jarbor.audit;

/** Record the selected trash batches before they disappear, in the cleanup transaction. */
public interface PurgeAudit {
    int logPurge(String actor,String repo,int days);
}
