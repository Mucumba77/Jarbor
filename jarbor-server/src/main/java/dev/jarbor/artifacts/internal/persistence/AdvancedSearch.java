package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.shared.Inputs;
import java.time.*;
import java.time.format.DateTimeParseException;
import java.util.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.BAD_REQUEST;

/** File predicates are applied to the visible catalog before grouping or pagination. */
record AdvancedSearch(String condition,Order order) {
    enum Order {
        NEWEST("created desc,repo,path","latest desc,g,a","latest desc,v,repo"),
        OLDEST("created,repo,path","latest,g,a","latest,v,repo"),
        NAME("lower(split_part(path,'/',-1)),repo,path","lower(a),g,a","latest desc,v,repo");

        final String files,modules,sources;
        Order(String files,String modules,String sources){
            this.files=files;
            this.modules=modules;
            this.sources=sources;
        }
    }

    // Leave only Maven fields for CoordinateFilters.condition, which also rejects unknown keys.
    static AdvancedSearch take(Map<String,String> fields,List<Object> args){
        StringBuilder sql=new StringBuilder();
        String folder=fields.remove("folder"),name=fields.remove("fileName");
        if(folder!=null){
            if(folder.endsWith("/")) folder=folder.substring(0,folder.length()-1);
            sql.append(" and starts_with(path,?)");
            args.add(Inputs.safePath(folder)+"/");
        }
        if(name!=null){
            require(name.matches("[a-zA-Z0-9_+@.~\\-]{1,512}"),"Ungültiges Dateinamensfragment.");
            sql.append(" and strpos(lower(split_part(path,'/',-1)),?)>0");
            args.add(name.toLowerCase(Locale.ROOT));
        }
        String kind=fields.remove("kind"),source=fields.remove("source");
        if(kind!=null){
            require(kind.equals("release")||kind.equals("snapshot"),"Ungültige Maven-Versionsart.");
            // Both comparisons exclude loose files and metadata, whose version is NULL.
            sql.append(" and right(maven->>'version',9)").append(kind.equals("snapshot")?"=":"<>").append("'-SNAPSHOT'");
        }
        if(source!=null){
            require(source.equals("local")||source.equals("remote"),"Ungültige Ablagequelle.");
            // PathFilter already restricted the physical routes. Validate here in the usual field order.
        }
        LocalDate from=date(fields.remove("storedFrom")),to=date(fields.remove("storedTo"));
        require(from==null||to==null||!from.isAfter(to),"Das Anfangsdatum liegt nach dem Enddatum.");
        if(from!=null){
            sql.append(" and created>=?");
            args.add(from.atStartOfDay().atOffset(ZoneOffset.UTC));
        }
        if(to!=null){
            sql.append(" and created<?");
            args.add(to.plusDays(1).atStartOfDay().atOffset(ZoneOffset.UTC));
        }
        Long min=bytes(fields.remove("minBytes")),max=bytes(fields.remove("maxBytes"));
        require(min==null||max==null||min<=max,"Die Mindestgröße übersteigt die Höchstgröße.");
        if(min!=null){sql.append(" and size>=?");args.add(min);}
        if(max!=null){sql.append(" and size<=?");args.add(max);}
        Order order=switch(fields.remove("sort")){
            case null -> Order.NEWEST;
            case "newest" -> Order.NEWEST;
            case "oldest" -> Order.OLDEST;
            case "name" -> Order.NAME;
            default -> throw new ResponseStatusException(BAD_REQUEST,"Ungültige Sortierung.");
        };
        return new AdvancedSearch(sql.toString(),order);
    }

    private static LocalDate date(String input){
        if(input==null)return null;
        String error="Gültiges UTC-Datum als JJJJ-MM-TT angeben.";
        require(input.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")&&!input.startsWith("0000"),error);
        try{return LocalDate.parse(input);}
        catch(DateTimeParseException e){throw new ResponseStatusException(BAD_REQUEST,error);}
    }

    private static Long bytes(String input){
        if(input==null)return null;
        String error="Dateigröße in ganzen Bytes zwischen 0 und 9007199254740991 angeben.";
        require(input.matches("[0-9]{1,16}"),error);
        long value=Long.parseLong(input);
        require(value<=9_007_199_254_740_991L,error);
        return value;
    }
}
