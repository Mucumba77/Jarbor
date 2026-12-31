package dev.jarbor.configuration;

import java.net.URI;
import java.util.Arrays;
import java.util.List;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.BAD_REQUEST;

public final class WebhookTarget {
    private WebhookTarget() {}

    public static URI endpoint(String url,List<String> allowed){
        URI u;
        try{u=URI.create(url);}catch(IllegalArgumentException ex){throw new ResponseStatusException(BAD_REQUEST,"Ungültige HTTPS-Adresse.");}
        require(url.length()<=2048 && "https".equals(u.getScheme()) && u.getHost()!=null &&
                u.getRawUserInfo()==null && u.getRawQuery()==null && u.getRawFragment()==null &&
                u.getPort()!=0 && u.getPort()<=65535 && !u.getRawAuthority().endsWith(":") &&
                allowed.contains(u.getRawAuthority()) && u.getRawPath().matches("[a-zA-Z0-9_+@.~/\\-]*") &&
                !Arrays.asList(u.getPath().split("/")).contains("..") && u.normalize().equals(u),
                "Freigegebenes HTTPS-Ziel ohne Zugangsdaten, Parameter und Fragment angeben.");
        return u;
    }
}
