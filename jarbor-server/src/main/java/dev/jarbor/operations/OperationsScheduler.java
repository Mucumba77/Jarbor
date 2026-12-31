package dev.jarbor.operations;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Background entry points share application services with the HTTP adapters. */
@Component
class OperationsScheduler {
    private final Backups backups;
    private final Cleanup cleanup;
    private final Integrity integrity;
    private final Monitoring monitoring;

    OperationsScheduler(Backups backups,Cleanup cleanup,Integrity integrity,Monitoring monitoring){
        this.backups=backups;
        this.cleanup=cleanup;
        this.integrity=integrity;
        this.monitoring=monitoring;
    }

    @Scheduled(initialDelay=10000,fixedDelay=10000)
    void retryBackup(){backups.retryCompletion();}

    @Scheduled(initialDelay=15000,fixedDelay=15000)
    void backup(){backups.daily();}

    @Scheduled(initialDelay=10000,fixedDelay=10000)
    void retryCleanup(){cleanup.retryCompletion();}

    @Scheduled(initialDelay=30000,fixedDelay=15000)
    void clean(){cleanup.run();}

    @Scheduled(initialDelay=10000,fixedDelay=10000)
    void verify(){integrity.tick();}

    @Scheduled(initialDelay=15000,fixedDelay=30000)
    void monitor(){monitoring.check();}
}
