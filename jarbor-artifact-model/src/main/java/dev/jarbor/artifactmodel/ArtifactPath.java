package dev.jarbor.artifactmodel;

import java.util.regex.Pattern;

/** Maven path rules shared by the server and command-line client. */
public final class ArtifactPath {
    private static final Pattern SEGMENT=Pattern.compile("[a-zA-Z0-9_+@.~\\-]+");
    public static final java.util.Set<String> HASHES=java.util.Set.of("sha1","md5","sha256","sha512");
    private ArtifactPath() {}

    public static String sidecar(String path) {
        String ext=path.substring(path.lastIndexOf('.')+1);
        return HASHES.contains(ext) && path.contains(".")?ext:"";
    }

    private static void require(boolean valid,String message){
        if(!valid)throw new IllegalArgumentException(message);
    }

    public static String validate(String path){
        require(path!=null && !path.isEmpty() && path.length()<=1500,"Ungültige Pfadlänge");
        for(String part:path.split("/",-1))
            require(SEGMENT.matcher(part).matches() && !part.equals(".") && !part.equals(".."),"Ungültiger Pfad");
        return path;
    }

    public static boolean metadata(String path){return path.endsWith("/maven-metadata.xml");}
    public static boolean snapshot(String path){
        int separator=path.lastIndexOf('/');
        return separator>=0 && path.substring(0,separator).endsWith("-SNAPSHOT");
    }

    public record Version(String directory,String group,String artifact,String version){
        public String index(){return parent(directory)+"/maven-metadata.xml";}
        public String coordinates(){return group+":"+artifact+":"+version;}
    }
    public static String parent(String path){return path.substring(0,Math.max(0,path.lastIndexOf('/')));}
    public static String name(String path){return path.substring(path.lastIndexOf('/')+1);}

    // A version operation is restricted to the immediate files of a conventional Maven directory.
    public static Version version(String path){
        String directory=parent(path);
        String module=parent(directory);
        String group=parent(module);
        if(group.isEmpty()) return null;
        String artifact=name(module), version=name(directory);
        String file=name(path);
        if(!snapshot(path)){
            String base=artifact+"-"+version;
            if(!file.startsWith(base+".") && !file.startsWith(base+"-")) return null;
        }
        return new Version(directory,group.replace('/','.'),artifact,version);
    }
}
