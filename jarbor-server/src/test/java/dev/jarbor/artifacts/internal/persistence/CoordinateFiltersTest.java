package dev.jarbor.artifacts.internal.persistence;

import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class CoordinateFiltersTest {
    @Test void fragmentsUseIndependentFields(){
        var filters=CoordinateFilters.fragments(" : PoRt : : : tar.gz");
        assertEquals(Map.of("artifactId","PoRt","extension","tar.gz"),filters);
        var args=new ArrayList<Object>();
        CoordinateFilters.condition(filters,false,args);
        assertEquals(List.of("%port%","tar.gz"),args);
        assertEquals("%foo!_!!1!%\\%",CoordinateFilters.contains("FOO_!1%\\"));
        args.clear();
        CoordinateFilters.condition(filters,true,args);
        assertEquals(List.of("PoRt","{\"artifactId\":\"PoRt\",\"extension\":\"tar.gz\"}"),args);
    }
    @Test void invalidFiltersAreBadRequests(){
        for(String q:List.of("::::","a:b:c:d:e:f",":a/b","::::.jar",":x%","x:"+"a".repeat(513))){
            var error=assertThrows(ResponseStatusException.class,()->CoordinateFilters.condition(
                    CoordinateFilters.fragments(q),false,new ArrayList<>()),q);
            assertEquals(400,error.getStatusCode().value());
        }
    }
}
