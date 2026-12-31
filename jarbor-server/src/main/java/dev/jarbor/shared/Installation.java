package dev.jarbor.shared;

import java.nio.file.Path;
import org.springframework.boot.system.ApplicationHome;

public final class Installation {
    private Installation(){}

    public static Path program(){
        return new ApplicationHome(Installation.class).getDir().toPath().toAbsolutePath().normalize();
    }
}
