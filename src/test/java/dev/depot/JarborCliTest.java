package dev.depot;

import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.*;
import java.nio.file.*;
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
}
