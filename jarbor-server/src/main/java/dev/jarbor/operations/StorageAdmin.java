package dev.jarbor.operations;

import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.operations.StorageInventory.Usage;
import dev.jarbor.operations.internal.persistence.StoragePolicyStore;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.RepositoryManagement;
import static dev.jarbor.shared.JsonInput.text;

import tools.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.Files;
import java.time.Instant;
import java.util.*;
import org.springframework.transaction.annotation.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.*;

@Service
public class StorageAdmin {
    private final IdentityAccess identities;
    private final StoragePolicyStore policies;
    private final Catalog c;
    private final Storage storage;
    private final StorageInventory inventory;
    private final Cleanup cleanup;
    private final RepositoryManagement repositories;
    StorageAdmin(IdentityAccess identities,StoragePolicyStore policies,Catalog c,Storage storage,Cleanup cleanup,
                 RepositoryManagement repositories,StorageInventory inventory){
        this.inventory=inventory;
        this.identities=identities;
        this.policies=policies;
        this.repositories=repositories;
        this.c=c;
        this.storage=storage;
        this.cleanup=cleanup;
    }

    record Overview(long activeBytes,long trashBytes,long objectBytes,long orphanBytes,long freeBytes,long orphanCount,
                    long trashCount,int days,String revision,Instant lastRun,String lastResult,List<Usage> repositories,
                    int orphanDays,long eligibleCount,long eligibleBytes,long heldCount,long heldBytes,
                    long untrackedCount,Instant nextEligibleAt,String cleanupSchedule,Instant cleanupNext){}

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Overview overview(Access.User user) throws IOException {
        user.admin();
        var rows=inventory.usage();
        var policy=policies.current();
        var stats=cleanup.stats(Cleanup.policy(policy));
        long free=Files.getFileStore(storage.root()).getUsableSpace();
        return new Overview(
                rows.stream().mapToLong(Usage::activeBytes).sum(), rows.stream().mapToLong(Usage::trashBytes).sum(),
                stats.total,stats.bytes,free,stats.count,rows.stream().mapToLong(Usage::trashCount).sum(),
                policy.days(),policy.revision().toString(),policy.lastRun(),policy.lastResult(),rows,
                policy.orphanDays(),stats.count-stats.heldCount,stats.bytes-stats.heldBytes,
                stats.heldCount,stats.heldBytes,stats.untrackedCount,stats.nextEligibleAt,
                CleanupSchedule.slot(policy).schedule().description(),policy.nextRun());
    }

    public static long number(JsonNode body,String field,long max){
        var value=body.path(field);
        require(value.isIntegralNumber() && value.canConvertToLong() && value.longValue()>=0 && value.longValue()<=max,
                "Ungültiger Wert für "+field);
        return value.longValue();
    }
    static void changed(boolean stale){
        if(stale) throw new ResponseStatusException(CONFLICT,"Der Stand hat sich geändert. Bitte neu laden und prüfen.");
    }

    void quota(Access.User user,JsonNode body){
        user.admin();
        repositories.quota(user,text(body,"repo"),number(body,"quotaBytes",1L<<50),text(body,"revision"));
    }

    @Transactional
    void retention(Access.User user,JsonNode body){
        identities.lockAdmin(user);
        int days=(int)number(body,"days",3650);
        policies.lock();
        var old=CleanupSchedule.slot(policies.current());
        changed(!old.revision().toString().equals(text(body,"revision")));
        var schedule=CleanupSchedule.parse(body,old.schedule());
        int current=old.orphanDays();
        int orphanDays=body.has("orphanDays")?(int)number(body,"orphanDays",3650):current;
        require(orphanDays>0,"Die Haltefrist beträgt mindestens einen Tag.");
        require((days==0 && orphanDays==current) || "AKTIVIEREN".equals(text(body,"confirm")),"Bestätigung erforderlich.");
        policies.edit(days,orphanDays,schedule.frequency(),schedule.time(),schedule.weekday(),
                schedule.afterEdit(days,old,Instant.now(),java.time.ZoneId.systemDefault()),UUID.randomUUID());
        c.log(user.name(),"RETENTION","",(days==0?"Aus":"Papierkorb "+days+" Tage · "+schedule.description())+
                ", Haltefrist "+orphanDays+" Tage");
    }

    void observe(Access.User user,JsonNode body){
        user.admin();
        require(body.isObject() && body.isEmpty(),"Leeres JSON-Objekt erforderlich.");
        cleanup.observe(user);
    }

    private Cleanup.Selection selection(JsonNode body){
        var mode=text(body,"mode");
        String repo=text(body,"repo");
        int days=(int)number(body,"days",3650);
        require(mode.equals("trash") || mode.equals("orphans") && repo.isEmpty() && days==0,
                "Ungültige Auswahl für die Bereinigung.");
        return new Cleanup.Selection(mode,repo,days);
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Cleanup.Preview preview(Access.User user,JsonNode body) throws IOException {
        user.admin();
        return cleanup.plan(selection(body),user.receiptOwner()).preview();
    }

    Cleanup.Result apply(Access.User user,JsonNode body){
        user.admin();
        require("LÖSCHEN".equals(text(body,"confirm")),"Bitte mit LÖSCHEN bestätigen.");
        return cleanup.apply(user,selection(body),text(body,"revision"));
    }
}
