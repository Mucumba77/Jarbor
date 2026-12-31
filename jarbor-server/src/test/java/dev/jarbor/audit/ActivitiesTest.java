package dev.jarbor.audit;

import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class ActivitiesTest {
    @Test void cursorIsPositiveAndNeverRounded(){
        assertEquals(Long.MAX_VALUE,HistoryFilters.positive("9223372036854775807","before"));
        for(String invalid:new String[]{"","1.5"," 2","0","-1","9223372036854775808","+1","1e5","3\n"})
            assertThrows(ResponseStatusException.class,()->HistoryFilters.positive(invalid,"before"));
    }

    @Test void timestampsRequireAnOffsetAndSupportedYear(){
        assertNull(HistoryFilters.instant(""));
        assertEquals(Instant.parse("2026-03-28T23:00:00Z"),HistoryFilters.instant("2026-03-29T00:00:00+01:00"));
        for(String invalid:new String[]{"2026-03-01","2026-03-01T10:00:00","2026-02-29T00:00:00Z",
                "0000-01-01T00:00:00Z","+10000-01-01T00:00:00Z"})
            assertThrows(ResponseStatusException.class,()->HistoryFilters.instant(invalid));
    }

    @Test void cellsAreQuotedAndRemainOnOneLine(){
        assertEquals("\"Anna; \"\"Review\"\"\"",Activities.cell("Anna; \"Review\""));
        assertEquals("\"a  b c\"",Activities.cell("a\r\nb\tc"));
        assertEquals("\"group/a-1.0.jar\"",Activities.cell("group/a-1.0.jar"));
        assertEquals("\"\"",Activities.cell(""));
    }

    @Test void spreadsheetFormulasRemainTextEvenAfterInvisibleCharacters(){
        for(String prefix:new String[]{"=","-","+","@","\t=","  @","\u00a0+","\ufeff=","\u200b-","＋","＝"})
            assertTrue(Activities.cell(prefix+"1").startsWith("\"'"));
    }
}
