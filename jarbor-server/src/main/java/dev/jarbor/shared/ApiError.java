package dev.jarbor.shared;

import java.util.List;

/** Jarbor message and Artifactory-compatible details, shared by MVC and the security filter. */
public record ApiError(String message,List<Detail> errors) {
    public record Detail(int status,String message){}

    public static ApiError of(int status,String message){
        return new ApiError(message,List.of(new Detail(status,message)));
    }
}
