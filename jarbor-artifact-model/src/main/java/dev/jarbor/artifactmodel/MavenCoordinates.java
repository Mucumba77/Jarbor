package dev.jarbor.artifactmodel;

import java.util.List;
import java.util.regex.Pattern;

/** One interpretation of the repository layout for display, search and related files. */
public record MavenCoordinates(String groupId,String artifactId,String version,String classifier,String extension) {
    private static final Pattern TIMESTAMP=Pattern.compile("[0-9]{8}[.][0-9]{6}-[0-9]+");
    private static final List<String> COMPOUND=List.of(".tar.gz",".tar.bz2",".tar.xz",".jar.asc",".pom.asc");

    public static MavenCoordinates of(String path){
        var v=ArtifactPath.version(path);
        if(v==null || ArtifactPath.metadata(path)) return null;
        String file=ArtifactPath.name(path),base=v.artifact()+"-"+v.version();
        if(!file.startsWith(base+".") && !file.startsWith(base+"-")){
            if(!v.version().endsWith("-SNAPSHOT")) return null;
            String prefix=base.substring(0,base.length()-"SNAPSHOT".length());
            if(!file.startsWith(prefix)) return null;
            var matcher=TIMESTAMP.matcher(file).region(prefix.length(),file.length());
            if(!matcher.lookingAt()) return null;
            base=file.substring(0,matcher.end());
        }
        String suffix=file.substring(base.length());
        int dot=suffix.lastIndexOf('.');
        if(suffix.startsWith(".")) dot=0;
        else for(String ext:COMPOUND){
            if(suffix.endsWith(ext)){dot=suffix.length()-ext.length();break;}
        }
        if(dot<0 || dot==suffix.length()-1 || dot!=0 && (!suffix.startsWith("-") || dot==1)) return null;
        return new MavenCoordinates(v.group(),v.artifact(),v.version(),dot==0?"":suffix.substring(1,dot),suffix.substring(dot+1));
    }

    public String buildPath(String path){
        int end=path.length()-1-extension.length()-(classifier.isEmpty()?0:classifier.length()+1);
        return path.substring(0,end);
    }

    public String pom(String path){return buildPath(path)+".pom";}
}
