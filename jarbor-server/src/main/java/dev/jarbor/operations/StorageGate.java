package dev.jarbor.operations;

import jakarta.servlet.http.*;
import dev.jarbor.analysis.SnapshotGate;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.CONFLICT;

/** One object directory belongs to one Jarbor process (depot.lock). Hold the shared
 * side from before resolution/streaming through completion of the DB transaction. */
@Configuration
@EnableScheduling
public class StorageGate implements WebMvcConfigurer, HandlerInterceptor, SnapshotGate {
    private final ReentrantReadWriteLock gate=new ReentrantReadWriteLock();

    @Override public void addInterceptors(InterceptorRegistry registry){
        registry.addInterceptor(this);
    }
    private boolean protectedRequest(Object handler){
        return handler instanceof HandlerMethod method &&
                !method.hasMethodAnnotation(WithoutStorageReadLock.class) &&
                !method.getBeanType().isAnnotationPresent(WithoutStorageReadLock.class);
    }
    @Override public boolean preHandle(HttpServletRequest request,HttpServletResponse response,Object handler){
        if(protectedRequest(handler)) gate.readLock().lock();
        return true;
    }
    @Override public void afterCompletion(HttpServletRequest request,HttpServletResponse response,Object handler,Exception error){
        if(protectedRequest(handler)) gate.readLock().unlock();
    }
    // Reserve across the handoff from the request thread to the scanner.
    private boolean inspecting;
    synchronized void reserveInspection(){
        if(inspecting || gate.isWriteLocked())throw new ResponseStatusException(CONFLICT,
                "Im Speicher läuft bereits eine Prüfung oder Bereinigung.");
        inspecting=true;
    }
    synchronized void releaseInspection(){inspecting=false;}
    synchronized void enterRepair(){
        if(inspecting || !gate.writeLock().tryLock())throw new ResponseStatusException(CONFLICT,
                "Der Speicher wird gerade verwendet. Bitte die Reparatur erneut prüfen.");
    }
    synchronized void enter(){
        if(inspecting)throw new ResponseStatusException(CONFLICT,
                "Die Integritätsprüfung läuft. Bitte nach Abschluss erneut versuchen.");
        if(!gate.writeLock().tryLock()) throw new ResponseStatusException(CONFLICT,
                "Jarbor verarbeitet noch Anfragen. Bitte die Bereinigung später erneut starten.");
    }
    void leave(){gate.writeLock().unlock();}
    @Override public void beginSnapshot(){gate.readLock().lock();}
    @Override public void endSnapshot(){gate.readLock().unlock();}
}
