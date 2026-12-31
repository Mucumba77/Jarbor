package dev.jarbor.cli;

import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class JarborCliTest {
    @TempDir Path temp;
    private final ByteArrayOutputStream output=new ByteArrayOutputStream();
    private int run(String url,String... args){
        var stream=new PrintStream(output);
        return JarborCli.run(args,Map.of("DEPOT_URL",url,"DEPOT_TOKEN","sensitive-test-token"),stream,stream);
    }

    @Test void rejectAmbiguousOrInsecureOrigins(){
        for(String url:List.of("","http://example.org","http://127.0.0.1.example.org","https://name:secret@example.org",
                "https://example.org/artifactory","https://example.org#fragment","http://127.0.0.1:0")){
            assertEquals(2,run(url,"ping"));
        }
        assertFalse(output.toString().contains("secret"));
    }

    @Test void noFollowOrBodyEcho()throws Exception{
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        var requests=new AtomicInteger();
        server.createContext("/",exchange->{
            try(exchange){
                requests.incrementAndGet();
                exchange.getResponseHeaders().set("Location","/other");
                exchange.sendResponseHeaders(302,0);
                exchange.getResponseBody().write("sensitive-test-token".getBytes());
            }
        });
        server.start();
        try{
            assertEquals(1,run("http://127.0.0.1:"+server.getAddress().getPort(),"ping"));
            assertEquals(1,requests.get());
            assertFalse(output.toString().contains("sensitive-test-token"));
        }finally{server.stop(0);}
    }

    @Test void malformedJsonFailsWithoutEchoingTheResponse()throws Exception{
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/",exchange->{
            try(exchange){
                exchange.sendResponseHeaders(200,0);
                exchange.getResponseBody().write("[] sensitive-test-token".getBytes());
            }
        });
        server.start();
        try{
            assertEquals(1,run("http://127.0.0.1:"+server.getAddress().getPort(),"repos"));
            assertFalse(output.toString().contains("sensitive-test-token"));
        }finally{server.stop(0);}
    }

    @Test void downloadedBytesRequireServerDigest()throws Exception{
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/",exchange->{
            try(exchange){
                if(exchange.getRequestURI().getPath().endsWith("wrong.jar"))
                    exchange.getResponseHeaders().set("X-Checksum-Sha256","0".repeat(64));
                exchange.sendResponseHeaders(200,3);
                exchange.getResponseBody().write(new byte[]{1,2,3});
            }
        });
        server.start();
        try{
            for(String file:List.of("missing.jar","wrong.jar")){
                assertEquals(5,run("http://127.0.0.1:"+server.getAddress().getPort(),"download","repo/"+file,temp.resolve(file).toString()));
            }
            try(var files=Files.list(temp)){assertEquals(0,files.count());}
        }finally{server.stop(0);}
    }

    private static final byte[] PAYLOAD={0,1,2,3,127,-128,-1};
    private static final String ARTIFACT="repo/org/example/lib/1/lib-1.jar";
    private static String checksum()throws Exception{
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(PAYLOAD));
    }

    private int download(Path target,String... options)throws Exception{
        var digest=checksum();
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/artifactory/"+ARTIFACT,exchange->{
            try(exchange){
                if(!"GET".equals(exchange.getRequestMethod()) ||
                        !"Bearer sensitive-test-token".equals(exchange.getRequestHeaders().getFirst("Authorization"))){
                    exchange.sendResponseHeaders(403,-1);
                    return;
                }
                exchange.getResponseHeaders().set("X-Checksum-Sha256",digest);
                exchange.sendResponseHeaders(200,PAYLOAD.length);
                exchange.getResponseBody().write(PAYLOAD);
            }
        });
        server.start();
        try{
            var args=new ArrayList<>(List.of("download",ARTIFACT,target.toString()));
            Collections.addAll(args,options);
            return run("http://127.0.0.1:"+server.getAddress().getPort(),args.toArray(String[]::new));
        }finally{server.stop(0);}
    }

    @Test void downloadPublishesOnlyVerifiedBytes()throws Exception{
        var target=temp.resolve("local copy.jar");
        assertEquals(0,download(target,"--sha256",checksum().toUpperCase(Locale.ROOT)));
        assertArrayEquals(PAYLOAD,Files.readAllBytes(target));
        assertTrue(output.toString().contains(checksum()));
        assertFalse(output.toString().contains("sensitive-test-token"));
        try(var files=Files.list(temp)){assertEquals(List.of(target),files.toList());}
    }

    @Test void downloadRejectsDifferentUserDigestDespiteCorrectServerDigest()throws Exception{
        var target=temp.resolve("wrong-pin.jar");
        assertEquals(5,download(target,"--sha256","0".repeat(64)));
        assertFalse(Files.exists(target));
        try(var files=Files.list(temp)){assertEquals(0,files.count());}
    }

    @Test void downloadDoesNotReplaceExistingFile()throws Exception{
        var target=Files.writeString(temp.resolve("existing.jar"),"original");
        assertEquals(1,download(target));
        assertEquals("original",Files.readString(target));
        try(var files=Files.list(temp)){assertEquals(List.of(target),files.toList());}
    }
}
