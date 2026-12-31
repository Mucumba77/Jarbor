package dev.jarbor.operations;

import java.time.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class IntegrityPlanTest {
    private static final ZoneId BERLIN=ZoneId.of("Europe/Berlin");

    @Test void dailyUsesServerClockAndIsStrictlyInTheFuture(){
        var slot=Instant.parse("2026-02-02T22:59:00Z");
        assertEquals(slot,IntegrityPlan.next("23:59",0,slot.minusNanos(1),BERLIN));
        assertEquals(slot.plusSeconds(86400),IntegrityPlan.next("23:59",0,slot,BERLIN));
        assertEquals(Instant.parse("2026-02-03T00:00:00Z"),IntegrityPlan.next("00:00",0,slot,ZoneOffset.UTC));
    }

    @Test void weeklyWrapsAcrossYearAndKeepsLocalWeekday(){
        var slot=Instant.parse("2026-12-27T23:15:00Z");
        assertEquals(slot,IntegrityPlan.next("00:15",1,slot.minusSeconds(60),BERLIN));
        assertEquals(Instant.parse("2027-01-03T23:15:00Z"),IntegrityPlan.next("00:15",1,slot,BERLIN));
        assertEquals(Instant.parse("2027-01-02T23:15:00Z"),IntegrityPlan.next("00:15",7,slot,BERLIN));
    }

    @Test void missingHourMovesForwardOnceAndThenReturnsToRequestedTime(){
        var slot=Instant.parse("2026-03-29T01:30:00Z");
        assertEquals(slot,IntegrityPlan.next("02:30",7,slot.minusSeconds(3600),BERLIN));
        assertEquals(Instant.parse("2026-03-30T00:30:00Z"),IntegrityPlan.next("02:30",0,slot,BERLIN));
    }

    @Test void repeatedHourDoesNotCreateSecondSlotEvenOnRestart(){
        var first=Instant.parse("2026-10-25T00:30:00Z");
        assertEquals(first,IntegrityPlan.next("02:30",0,first.minusSeconds(60),BERLIN));
        for(long seconds:new long[]{0,1800,3599,3600})
            assertEquals(Instant.parse("2026-10-26T01:30:00Z"),IntegrityPlan.next("02:30",0,first.plusSeconds(seconds),BERLIN));
    }

    @Test void collisionWindowHasExactCutoff(){
        var slot=Instant.parse("2026-10-25T00:30:00Z");
        assertFalse(IntegrityPlan.expired(slot,slot.plusSeconds(3600).minusNanos(1)));
        assertTrue(IntegrityPlan.expired(slot,slot.plusSeconds(3600)));
    }
}
