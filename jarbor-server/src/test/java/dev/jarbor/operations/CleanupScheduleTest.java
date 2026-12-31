package dev.jarbor.operations;

import tools.jackson.databind.ObjectMapper;
import java.time.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class CleanupScheduleTest {
    private static final ZoneId BERLIN=ZoneId.of("Europe/Berlin");
    private static final Instant NOW=Instant.parse("2026-03-29T00:30:00Z");
    private static final CleanupSchedule HOURLY=new CleanupSchedule("hourly","04:00",0);
    private static final CleanupSchedule DAILY=new CleanupSchedule("daily","02:30",0);

    @Test void hourlyIsElapsedTimeEvenAcrossClockChanges(){
        assertEquals(NOW.plusSeconds(3600),HOURLY.next(NOW,BERLIN));
        var fall=Instant.parse("2026-10-25T00:30:00Z");
        assertEquals(fall.plusSeconds(3600),HOURLY.next(fall,BERLIN));
    }
    @Test void weeklyUsesWallTimeAndNeverRepeatsAnOverlappingHour(){
        var sunday=new CleanupSchedule("weekly","02:30",7);
        assertEquals(Instant.parse("2026-03-29T01:30:00Z"),sunday.next(NOW,BERLIN));
        assertEquals(Instant.parse("2026-11-01T01:30:00Z"),
                sunday.next(Instant.parse("2026-10-25T00:30:00Z"),BERLIN));
    }
    @Test void editingRetentionDoesNotPostponePendingCleanup(){
        var old=new CleanupSchedule.Slot(UUID.randomUUID(),NOW.minusSeconds(2),30,7,HOURLY);
        assertEquals(old.due(),HOURLY.afterEdit(21,old,NOW,BERLIN));
        assertNull(HOURLY.afterEdit(0,old,NOW,BERLIN));
        assertEquals(DAILY.next(NOW,BERLIN),DAILY.afterEdit(21,old,NOW,BERLIN));
    }
    @Test void restartPreservesDueAndHourlySlotsAndReevaluatesTheServerZone(){
        var future=NOW.plusSeconds(2700);
        assertEquals(NOW,HOURLY.onRestart(null,NOW,BERLIN));
        assertEquals(future,HOURLY.onRestart(future,NOW,BERLIN));
        assertEquals(NOW,DAILY.onRestart(NOW,NOW.plusSeconds(7200),BERLIN));
        assertEquals(DAILY.next(NOW,ZoneOffset.UTC),DAILY.onRestart(future,NOW,ZoneOffset.UTC));
    }
    @Test void legacyRetentionEditsKeepAllScheduleFields()throws Exception{
        var json=new ObjectMapper();
        assertSame(DAILY,CleanupSchedule.parse(json.readTree("{\"days\":10}"),DAILY));
        assertThrows(ResponseStatusException.class,()->CleanupSchedule.parse(json.readTree("{\"weekday\":0}"),DAILY));
    }
}
