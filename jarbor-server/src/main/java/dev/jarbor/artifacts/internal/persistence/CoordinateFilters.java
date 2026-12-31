package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.shared.Inputs;
import java.util.*;
import static dev.jarbor.shared.Inputs.require;

final class CoordinateFilters {
    private CoordinateFilters(){}
    private static final List<String> FIELDS=List.of("groupId","artifactId","version","classifier","extension");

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
        args.add(Inputs.json.valueToTree(filters).toString());
        return where+" and maven @> cast(? as jsonb)";
    }
}
