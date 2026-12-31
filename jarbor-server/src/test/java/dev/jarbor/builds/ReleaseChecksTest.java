package dev.jarbor.builds;

import dev.jarbor.repositories.ReleasePolicy;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ReleaseChecksTest {
    private static final Instant SCANNED=Instant.parse("2026-03-01T10:00:00Z");
    private static final Instant LIMIT=SCANNED.plus(Duration.ofDays(30));
    private final ReleaseChecks checks=new ReleaseChecks(null,null,null,null,new ReleasePolicy(List.of("release"),List.of("GPL-3.0-only"),30));
    private final Builds.File file=new Builds.File("org.qa:app:1","source","org/qa/app/1/app-1.jar",
            "a".repeat(64),100,"available",UUID.randomUUID());

    private ReleaseChecks.Report report(String... licenses){
        return new ReleaseChecks.Report("qa",SCANNED.toString(),List.of(licenses),List.of());
    }
    private ReleaseChecks.Check evaluate(ReleaseChecks.Report report,String reason,Instant now){
        return checks.evaluate(file,new ReleaseChecks.Evidence(1,"revision",reason,report),now);
    }

    @Test void exactExpiryIsAlreadyTooLate(){
        var report=report("MIT");
        assertEquals("passed",evaluate(report,"",LIMIT.minusNanos(1)).status());
        assertEquals("expired",evaluate(report,"",LIMIT).status());
        assertEquals("expired",evaluate(report,"",LIMIT.plusNanos(1)).status());
    }

    @Test void manualHoldTakesPrecedenceWithoutChangingEvidence(){
        assertEquals("missing",evaluate(null,"",SCANNED).status());
        assertEquals("blocked",evaluate(null,"Sperre",SCANNED).status());
        var report=report("MIT");
        for(var now:List.of(SCANNED,LIMIT)){
            var held=evaluate(report,"Sperre",now);
            assertEquals("blocked",held.status());
            assertEquals("Sperre",held.blockReason());
            assertEquals(report,held.report());
        }
        assertEquals("passed",evaluate(report,"",SCANNED).status());
        assertEquals("blocked",evaluate(report("GPL-3.0-only"),"",SCANNED).status());
    }

    @Test void allLicensesMustBeResolvedAndAllowed(){
        assertEquals("blocked",evaluate(report(),"",SCANNED).status());
        for(String id:List.of("NONE","NoAssertion","unknown","gpl-3.0-ONLY")){
            assertEquals("blocked",evaluate(report("MIT",id),"",SCANNED).status(),id);
        }
        assertEquals("passed",evaluate(report("MIT","Apache-2.0"),"",SCANNED).status());
    }
}
