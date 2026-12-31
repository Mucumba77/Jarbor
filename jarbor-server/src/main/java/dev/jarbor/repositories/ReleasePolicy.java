package dev.jarbor.repositories;

import dev.jarbor.configuration.ReleaseSettings;

import java.util.List;
import dev.jarbor.shared.DepotProperties;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.FORBIDDEN;

/** Rules shared by direct uploads, copies, permission previews and build promotion. */
@Component
public final class ReleasePolicy {
    public static final String LICENSE=ReleaseSettings.LICENSE;
    private final List<String> targets,denied;
    private final int days;

    @Autowired
    ReleasePolicy(DepotProperties settings){
        this(settings.releaseRepos(),settings.deniedLicenses(),settings.scanDays());
    }

    public ReleasePolicy(List<String> targets,
                  List<String> denied,int days){
        this.days=days;
        this.targets=targets.stream().map(String::strip).filter(s->!s.isEmpty()).distinct().sorted().toList();
        this.denied=denied.stream().map(String::strip).filter(s->!s.isEmpty()).distinct().sorted().toList();
        ReleaseSettings.validate(this.targets,this.denied,days);
    }
    public int maximumAgeDays(){return days;}
    public List<String> deniedLicenses(){return denied;}

    public boolean protectedTarget(String key){return targets.contains(key);}
    public void requireDirectWrite(String key){
        if(protectedTarget(key))throw new ResponseStatusException(FORBIDDEN,"Geschütztes Ziel. Bitte über Builds freigeben.");
    }
}
