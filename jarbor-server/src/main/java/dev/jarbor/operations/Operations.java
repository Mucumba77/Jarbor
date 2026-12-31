package dev.jarbor.operations;

import dev.jarbor.shared.Installation;
import dev.jarbor.configuration.ServerConfig;
import dev.jarbor.identity.Access;
import java.io.File;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import dev.jarbor.shared.DepotProperties;
import org.springframework.stereotype.Service;

@Service
class Operations {
    private final ServerConfig config;
    private final Monitoring monitoring;
    private final Backups backups;
    private final Path data;
    Operations(ServerConfig config,Monitoring monitoring,Backups backups,DepotProperties settings){
        this.config=config;this.monitoring=monitoring;this.backups=backups;this.data=settings.data();
    }
    record Status(Instant time,String product,String serviceName,String version,String platform,String mode,String javaVersion,String bind,int port,
                  boolean https,Instant certificateExpires,String dataPath,String programPath,boolean externalDatabase,
                  boolean ready,Instant backupAt,boolean backupVerified){}
    Status status(Access.User user){
        user.admin();
        var last=backups.latestAvailable(user);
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
        return new Status(Instant.now(),"Jarbor",serviceName,Objects.requireNonNullElse(Operations.class.getPackage().getImplementationVersion(),"dev"),
                platform,mode,System.getProperty("java.version"),config.address.getHostAddress(),config.port,
                config.https(),config.expires,data.toString(),Installation.program().toString(),System.getenv("DEPOT_JDBC")!=null,
                monitoring.probe().ready(),last==null?null:last.created(),last!=null && Boolean.TRUE.equals(last.valid()));
    }
}
