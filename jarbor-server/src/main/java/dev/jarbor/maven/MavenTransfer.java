package dev.jarbor.maven;

import dev.jarbor.repositories.Catalog;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;

/** Request-local transfer counters. A negative byte count denotes an inactive direction. */
public record MavenTransfer(UUID instance,String key,long sent,long received){
    private static final String ATTRIBUTE=MavenTransfer.class.getName();

    static void route(HttpServletRequest request,Catalog.Repo repo,long sent,long received){
        request.setAttribute(ATTRIBUTE,new MavenTransfer(repo.instanceId(),repo.key(),sent,received));
    }

    public static MavenTransfer from(HttpServletRequest request){
        return (MavenTransfer)request.getAttribute(ATTRIBUTE);
    }
}
