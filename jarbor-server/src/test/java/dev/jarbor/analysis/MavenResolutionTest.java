package dev.jarbor.analysis;

import dev.jarbor.shared.Inputs;
import tools.jackson.databind.node.ObjectNode;
import java.io.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import static dev.jarbor.analysis.MavenResolution.*;
import static org.junit.jupiter.api.Assertions.*;

class MavenResolutionTest {
    private static ObjectNode request(){
        var node=Inputs.json.createObjectNode();
        for(String key:List.of("target","project"))
            node.putObject(key).put("repo","libs").put("path","org/demo/1/demo-1.pom").put("sha256","a".repeat(64));
        return node;
    }
    @Test void invalidWorkerMessageIsAnIoFailure(){
        var in=new DataInputStream(new ByteArrayInputStream(new byte[]{0,0,0,1,'{'}));
        assertThrows(IOException.class,()->receive(in,Lookup.class));
    }

    @Test void defaultsNeverReadLocalSettings(){
        var req=parse(request());
        assertEquals("all",req.scope());
        assertEquals(List.of(),req.profiles());
        assertTrue(req.properties().isEmpty());
    }
    @Test void explicitProfilesAndUserProperties(){
        var input=request();
        input.putArray("profiles").add("betrieb").add("!test");
        input.putObject("properties").put("seekarten.version","2.1");
        var parsed=parse(input);
        assertEquals(List.of("betrieb","!test"),parsed.profiles());
        assertEquals("2.1",parsed.properties().get("seekarten.version"));
    }
    @Test void noAmbiguousProfilesOrExtraneousParameters(){
        var input=request();
        input.putArray("profiles").add("betrieb").add("!betrieb");
        assertThrows(ResponseStatusException.class,()->parse(input));
        assertThrows(ResponseStatusException.class,()->parse(request().put("settings","local")));
        assertThrows(ResponseStatusException.class,()->parse(request().put("scope","unknown")));
    }
    @Test void timestampIsNotLostInLookup(){
        var first=new Lookup("de","demo","2-20251001.101500-1");
        var other=new Lookup("de","demo","2-20251001.101500-10");
        assertEquals("2-SNAPSHOT",first.baseVersion());
        assertEquals(other.baseVersion(),first.baseVersion());
        assertNotEquals(first,other);
        assertTrue(first.timestamped());
        assertFalse(new Lookup("de","demo","preview.20251001.101500-1").timestamped());
    }
    @Test void lastLookupAllowsReportButNoFurtherCatalogAccess()throws IOException{
        var lookup=new Message(new Lookup("de","demo","1"),null);
        var done=Report.failed("Ergebnis des Prüfprozesses");
        for(int requests:List.of(1024,1025)){
            var buffer=new ByteArrayOutputStream();
            var worker=new DataOutputStream(buffer);
            for(int i=0;i<requests;i++)send(worker,lookup);
            send(worker,new Message(null,done));
            var in=new DataInputStream(new ByteArrayInputStream(buffer.toByteArray()));
            var calls=new java.util.concurrent.atomic.AtomicInteger();
            var result=exchange(in,new DataOutputStream(OutputStream.nullOutputStream()),0,key->{
                calls.incrementAndGet();
                return new Reply(null,null,"POM nicht verfügbar");
            });
            assertEquals(1024,calls.get());
            if(requests>1024)assertTrue(result.issues().getFirst().contains("Suchgrenze"));
            else assertEquals(done,result);
        }
    }
    @Test void protocolIsFramedAndPreservesUnicode()throws IOException{
        var out=new ByteArrayOutputStream();
        var message=new Message(null,Report.failed("unvollständig · Überprüfung"));
        send(new DataOutputStream(out),message);
        assertEquals(message,receive(new DataInputStream(new ByteArrayInputStream(out.toByteArray())),Message.class));
        assertThrows(IOException.class,()->receive(new DataInputStream(new ByteArrayInputStream(
                new byte[]{127,-1,-1,-1})),Message.class));
    }
}
