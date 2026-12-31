package dev.jarbor.audit;

import java.time.*;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;

public final class HistoryFilters {
    private HistoryFilters(){}

    public static String text(Map<String,String> fields,String name,int max){
        String value=fields.getOrDefault(name,"");
        require(value.length()<=max && value.codePoints().noneMatch(Character::isISOControl),"Ungültiger Filter: "+name);
        return value;
    }
    public static int pageSize(Map<String,String> fields){
        long value=positive(fields.getOrDefault("limit","30"),"limit");
        require(value<=100,"Es sind höchstens 100 Einträge pro Seite möglich.");
        return Math.toIntExact(value);
    }
    public static long positive(String raw,String name){
        if(raw.matches("[1-9][0-9]{0,18}")){
            try{return Long.parseLong(raw);}catch(NumberFormatException ignored){}
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Ungültige Zahl: "+name);
    }
    public static Instant instant(String value){
        if(value.isEmpty())return null;
        try{
            Instant t=Instant.parse(value);
            int year=t.atOffset(ZoneOffset.UTC).getYear();
            if(year>=1&&year<=9999)return t;
        }catch(DateTimeException ignored){}
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Zeitpunkt mit Datum, Uhrzeit und Zeitzone angeben.");
    }
}
