package dev.depot;

import com.fasterxml.jackson.databind.*;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

/** Allowlisted CI input. Do not retain client properties, environment or credentials. */
record BuildReport(String name,String number,List<Ref> files) {
    record Ref(String module,String repo,String path,String sha256,boolean dependency){}
    static JsonNode body(HttpServletRequest request) throws IOException {
        return JsonInput.body(request);
    }
    static String label(JsonNode data,String key){
        String value=StorageAdmin.text(data,key);
        require(value.matches("[a-zA-Z0-9][a-zA-Z0-9._+\\-]{0,127}"),"Ungültige Build-Kennung.");
        return value;
    }
    static String sha(JsonNode file){
        String hash=StorageAdmin.text(file,"sha256");
        require(hash.matches("[a-fA-F0-9]{64}"),"SHA-256 muss aus 64 Hexadezimalzeichen bestehen.");
        return hash.toLowerCase(Locale.ROOT);
    }
    static BuildReport parse(JsonNode data){
        String name=label(data,"name"),number=label(data,"number");
        require(data.path("artifacts").isArray() && !data.path("artifacts").isEmpty(),"Mindestens eine Ausgabe erforderlich.");
        var refs=new ArrayList<Ref>();
        var keys=new HashSet<String>();
        for(String kind:List.of("artifacts","dependencies")){
            boolean dependency=kind.equals("dependencies");
            if(dependency && !data.has(kind)) continue;
            var files=data.path(kind);
            require(files.isArray() && files.size()<=1000-refs.size(),"Maximal 1.000 Dateien und Abhängigkeiten pro Build.");
            for(var item:files){
                String module=item.has("module")?StorageAdmin.text(item,"module"):"";
                require(module.matches("[a-zA-Z0-9._:+@~\\-]{0,256}"),"Ungültige Modulkennung.");
                String repo=StorageAdmin.text(item,"repo");
                require(repo.matches("[a-z][a-z0-9-]{0,62}"),"Ungültiger Repository-Schlüssel.");
                String path=Catalog.safePath(StorageAdmin.text(item,"path"));
                require(!Versions.name(path).equals("maven-metadata.xml") && MavenController.sidecar(path).isEmpty(),
                        "Maven-Metadaten und Prüfsummendateien sind keine Build-Dateien.");
                require(keys.add(dependency?module+"|"+repo+"|"+path:"|"+path),"Doppelte Build-Datei.");
                refs.add(new Ref(module,repo,path,sha(item),dependency));
            }
        }
        return new BuildReport(name,number,List.copyOf(refs));
    }
}
