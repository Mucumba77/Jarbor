package dev.depot;

import java.util.*;
import java.util.regex.Pattern;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static dev.depot.Catalog.require;

/** One interpretation of the repository layout for display, search and related files. */
record MavenCoordinates(String groupId,String artifactId,String version,String classifier,String extension) {
    private static final Pattern TIMESTAMP=Pattern.compile("[0-9]{8}[.][0-9]{6}-[0-9]+");
    private static final List<String> FIELDS=List.of("groupId","artifactId","version","classifier","extension");
    private static final List<String> COMPOUND=List.of(".tar.gz",".tar.bz2",".tar.xz",".jar.asc",".pom.asc");

    static MavenCoordinates of(String path){
        var v=Versions.of(path);
        if(v==null || Storage.metadata(path)) return null;
        String file=Versions.name(path),base=v.artifact()+"-"+v.version();
        if(!file.startsWith(base+".") && !file.startsWith(base+"-")){
            if(!v.version().endsWith("-SNAPSHOT")) return null;
            String prefix=base.substring(0,base.length()-"SNAPSHOT".length());
            if(!file.startsWith(prefix)) return null;
            var matcher=TIMESTAMP.matcher(file).region(prefix.length(),file.length());
            if(!matcher.lookingAt()) return null;
            base=file.substring(0,matcher.end());
        }
        String suffix=file.substring(base.length());
        int dot=suffix.lastIndexOf('.');
        if(suffix.startsWith(".")) dot=0;
        else for(String ext:COMPOUND){
            if(suffix.endsWith(ext)){dot=suffix.length()-ext.length();break;}
        }
        if(dot<0 || dot==suffix.length()-1 || dot!=0 && (!suffix.startsWith("-") || dot==1)) return null;
        return new MavenCoordinates(v.group(),v.artifact(),v.version(),dot==0?"":suffix.substring(1,dot),suffix.substring(dot+1));
    }

    String buildPath(String path){
        int end=path.length()-1-extension.length()-(classifier.isEmpty()?0:classifier.length()+1);
        return path.substring(0,end);
    }

    String pom(String path){return buildPath(path)+".pom";}

    static String json(String path){
        var coords=of(path);
        return coords==null?"{}":Catalog.json.valueToTree(coords).toString();
    }

    static Map<String,String> fragments(String query){
        String[] parts=query.split(":",-1);
        require(parts.length>=2 && parts.length<=5,"Maven-Koordinaten als Gruppe:Artefakt:Version[:Classifier[:Endung]] angeben.");
        var result=new LinkedHashMap<String,String>();
        for(int i=0;i<parts.length;i++){
            String part=parts[i].strip();
            if(!part.isEmpty()) result.put(FIELDS.get(i),part);
        }
        require(!result.isEmpty(),"Mindestens ein Maven-Suchfeld angeben.");
        return result;
    }

    static String contains(String value){
        return "%"+value.toLowerCase(Locale.ROOT).replace("!","!!").replace("%","!%").replace("_","!_")+"%";
    }

    static String condition(Map<String,String> filters,boolean exact,List<Object> args){
        if(filters.isEmpty()) return "";
        StringBuilder where=new StringBuilder();
        for(var entry:filters.entrySet()){
            String field=entry.getKey(),value=entry.getValue();
            require(FIELDS.contains(field) && value.matches("[a-zA-Z0-9_+@.~\\-]{1,512}")
                    && !(field.equals("extension") && value.startsWith(".")),"Ungültiges Maven-Suchfeld.");
            if(!exact && !(field.equals("artifactId") || field.equals("groupId"))){
                where.append(" and strpos(lower(maven->>'").append(field).append("'),?)>0");
                args.add(value.toLowerCase(Locale.ROOT));
            }else if(!exact){
                where.append(" and lower(maven->>'").append(field).append("') like ? escape '!'");
                args.add(contains(value));
            }else if(field.equals("artifactId")){
                // Give selective GAV queries a btree lookup even when other JSON keys are very common.
                where.append(" and maven->>'artifactId'=?");
                args.add(value);
            }
        }
        if(!exact) return where.toString();
        args.add(Catalog.json.valueToTree(filters).toString());
        return where+" and maven @> ?::jsonb";
    }
}

/** Backups contain the paths. Rebuild only missing derived rows, in resumable batches. */
@Component
@DependsOnDatabaseInitialization
final class MavenIndex {
    MavenIndex(JdbcTemplate db){
        long total=0,last=System.nanoTime();
        while(true){
            var rows=db.query("select repo,path from artifacts where maven is null order by repo,path limit 500",
                    (r,i)->new Object[]{MavenCoordinates.json(r.getString(2)),r.getString(1),r.getString(2)});
            if(rows.isEmpty()) break;
            db.batchUpdate("update artifacts set maven=?::jsonb where repo=? and path=? and maven is null",rows);
            total+=rows.size();
            if(total==rows.size() || System.nanoTime()-last>=15_000_000_000L){
                if("windows-service".equals(System.getenv("DEPOT_SERVICE"))) System.out.println("DEPOT_MAVEN_INDEX_PROGRESS");
                System.out.println("Maven-Index · "+total+" Pfade verarbeitet");
                last=System.nanoTime();
            }
        }
        if(total>0) System.out.println("Maven-Index vollständig · "+total+" Pfade aktualisiert");
    }
}
