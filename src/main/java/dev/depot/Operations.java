package dev.depot;

import java.io.File;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
class Operations {
    private final ServerConfig config;
    private final Monitoring monitoring;
    private final Backups backups;
    private final Path data;
    Operations(ServerConfig config,Monitoring monitoring,Backups backups,@Value("${depot.data}") Path data){
        this.config=config;this.monitoring=monitoring;this.backups=backups;this.data=data;
    }
    record Status(Instant time,String product,String serviceName,String version,String platform,String mode,String javaVersion,String bind,int port,
                  boolean https,Instant certificateExpires,String dataPath,String programPath,boolean externalDatabase,
                  boolean ready,Instant backupAt,boolean backupVerified){}
    @GetMapping("/api/v1/operations")
    Status status(@RequestAttribute Access.User user){
        user.admin();
        var last=backups.overview(user).items().stream().filter(Backups.Item::available).findFirst().orElse(null);
        String platform=File.separatorChar=='\\'?"windows":System.getProperty("os.name").equals("Linux")?"linux":"other";
        String mode=switch(System.getenv().getOrDefault("DEPOT_SERVICE","")){
            case "windows-service" -> "windows-service";
            case "systemd" -> "systemd";
            default -> "console";
        };
        String serviceName=switch(platform){
            case "windows" -> "Depot";
            case "linux" -> "depot.service";
            default -> null;
        };
        return new Status(Instant.now(),"Jarbor",serviceName,Objects.requireNonNullElse(Depot.class.getPackage().getImplementationVersion(),"dev"),
                platform,mode,System.getProperty("java.version"),config.address.getHostAddress(),config.port,
                config.https(),config.expires,data.toString(),Depot.program().toString(),System.getenv("DEPOT_JDBC")!=null,
                monitoring.probe().ready(),last==null?null:last.created(),last!=null && Boolean.TRUE.equals(last.valid()));
    }
}
