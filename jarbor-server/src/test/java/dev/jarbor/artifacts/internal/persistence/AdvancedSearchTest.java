package dev.jarbor.artifacts.internal.persistence;

import java.time.OffsetDateTime;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class AdvancedSearchTest {
    @Test void defaultsPreserveTheMavenQuery(){
        var fields=new HashMap<>(Map.of("groupId","org.example","version","1"));
        var args=new ArrayList<Object>();
        var filters=AdvancedSearch.take(fields,args);
        assertEquals(AdvancedSearch.Order.NEWEST,filters.order());
        assertEquals("",filters.condition());
        assertEquals(2,fields.size());
        assertTrue(args.isEmpty());
    }

    @Test void calendarDayEndsAtFollowingUtcMidnight(){
        var fields=new HashMap<>(Map.of("storedFrom","2024-02-29","storedTo","2024-02-29"));
        var args=new ArrayList<Object>();
        var search=AdvancedSearch.take(fields,args);
        assertEquals(List.of(OffsetDateTime.parse("2024-02-29T00:00Z"),
                OffsetDateTime.parse("2024-03-01T00:00Z")),args);
        assertTrue(search.condition().contains("created<?"));
        assertTrue(fields.isEmpty());
    }

    @Test void bindsLiteralValuesAfterExistingPermissions(){
        var fields=new HashMap<>(Map.of("fileName","A_+B.Jar","folder","org/test/","kind","release",
                "minBytes","0","maxBytes","9007199254740991","source","remote","sort","name","classifier","tests"));
        var args=new ArrayList<Object>(List.of("repo1"));
        var search=AdvancedSearch.take(fields,args);
        assertEquals(Map.of("classifier","tests"),fields);
        assertEquals(AdvancedSearch.Order.NAME,search.order());
        assertEquals(List.of("repo1","org/test/","a_+b.jar",0L,9_007_199_254_740_991L),args);
        assertFalse(search.condition().contains("org/test"));
        assertFalse(search.condition().contains("repos"));
    }

    @Test void rejectsInvalidRangesAndSelectors(){
        for(var fields:List.of(Map.of("kind",""),Map.of("source","virtual"),Map.of("sort","size desc"),
                Map.of("fileName","*/test"),Map.of("fileName","a".repeat(513)),Map.of("folder","a//"),
                Map.of("folder","../org"),Map.of("folder","/"),Map.of("minBytes","-1"),
                Map.of("minBytes","9007199254740992"),Map.of("minBytes","101","maxBytes","100"),
                Map.of("storedTo","2025-02-29"),Map.of("storedFrom","0000-01-01"),Map.of("storedFrom","2026-1-2"),
                Map.of("storedFrom","2025-03-01","storedTo","2025-02-28"))){
            var failure=assertThrows(ResponseStatusException.class,
                    ()->AdvancedSearch.take(new HashMap<>(fields),new ArrayList<>()),fields.toString());
            assertEquals(400,failure.getStatusCode().value());
        }
    }
}
