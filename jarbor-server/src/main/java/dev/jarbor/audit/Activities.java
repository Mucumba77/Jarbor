package dev.jarbor.audit;

import dev.jarbor.audit.AuditHistory.Page;
import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/activities")
public class Activities {
    private final AuditHistory history;
    Activities(AuditHistory history){this.history=history;}

    @GetMapping
    Page list(@AuthenticationPrincipal Access.User user,@RequestParam MultiValueMap<String,String> params){
        return history.list(user,params);
    }

    private static final Pattern INVISIBLE=Pattern.compile("[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}]");
    static String cell(String value){
        String clean=INVISIBLE.matcher(value).replaceAll(" ");
        int offset=0;
        while(offset<clean.length() && Character.isSpaceChar(clean.charAt(offset)))offset++;
        int first=offset<clean.length()?clean.codePointAt(offset):0;
        String prefix="=+-@＝＋－＠".indexOf(first)>=0?"'":"";
        return "\""+prefix+clean.replace("\"","\"\"")+"\"";
    }

    @AdminOnly
    @GetMapping("/export.csv")
    ResponseEntity<byte[]> export(@AuthenticationPrincipal Access.User user,@RequestParam MultiValueMap<String,String> params){
        var rows=history.export(user,params);
        var csv=new StringBuilder("\ufeff\"ID\";\"Zeitpunkt (UTC)\";\"Aktion\";\"Repository\";\"Ziel\";\"Ausgeführt von\"\r\n");
        for(var event:rows){
            csv.append(cell(event.id())).append(';').append(cell(event.time().toString())).append(';')
                    .append(cell(event.action())).append(';').append(cell(event.repo())).append(';')
                    .append(cell(event.path())).append(';').append(cell(event.actor())).append("\r\n");
        }
        return ResponseEntity.ok().contentType(new MediaType("text","csv",StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=\"depot-aktivitaeten.csv\"")
                .body(csv.toString().getBytes(StandardCharsets.UTF_8));
    }
}
