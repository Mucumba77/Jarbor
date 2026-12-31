package dev.jarbor.artifacts;

import java.io.*;
import java.util.*;
import org.apache.maven.artifact.repository.metadata.*;
import org.apache.maven.artifact.repository.metadata.io.xpp3.*;
import org.apache.maven.artifact.versioning.ComparableVersion;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

public final class MavenXml {
    private MavenXml(){}
    public static Metadata parse(byte[] bytes){
        try {
            String xml = new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
            if(xml.indexOf(0)>=0 || xml.contains("<!DOCTYPE") || xml.contains("<!ENTITY"))
                throw new IOException();
            return new MetadataXpp3Reader().read(new StringReader(xml),true);
        } catch(Exception e) {throw new ResponseStatusException(BAD_REQUEST,"Ungültige Maven-Metadaten");}
    }

    private static void compatible(Metadata a,Metadata b){
        if(!Objects.equals(a.getGroupId(),b.getGroupId()) || !Objects.equals(a.getArtifactId(),b.getArtifactId())
                || !Objects.equals(a.getVersion(),b.getVersion()))
            throw new ResponseStatusException(CONFLICT,"Abweichende Maven-Koordinaten");
    }

    public static boolean older(byte[] previous,byte[] incoming){
        var a=parse(previous);
        var b=parse(incoming);
        compatible(a,b);
        var old=a.getVersioning()==null?null:a.getVersioning().getSnapshot();
        var next=b.getVersioning()==null?null:b.getVersioning().getSnapshot();
        if(old==null || old.getTimestamp()==null) return false;
        if(next==null || next.getTimestamp()==null) return true;
        int order=next.getTimestamp().compareTo(old.getTimestamp());
        return order<0 || (order==0 && next.getBuildNumber()<old.getBuildNumber());
    }

    public static boolean needsMerge(byte[] previous,byte[] incoming){
        var a=parse(previous);
        var b=parse(incoming);
        compatible(a,b);
        var prefixes=new HashSet<>(b.getPlugins().stream().map(Plugin::getPrefix).toList());
        if(a.getPlugins().stream().anyMatch(p->!prefixes.contains(p.getPrefix()))) return true;
        return a.getVersioning()!=null && !a.getVersioning().getVersions().isEmpty() &&
                (b.getVersioning()==null || !new HashSet<>(b.getVersioning().getVersions())
                        .containsAll(a.getVersioning().getVersions()));
    }

    // Group plugin lists and artifact version lists are additive. A timestamped snapshot
    // must keep its source's complete classifier set, so that case is handled by the resolver.
    public static byte[] merge(List<byte[]> inputs) throws IOException {
        Metadata result=parse(inputs.getFirst());
        Set<String> versions=new LinkedHashSet<>();
        Map<String,Plugin> plugins=new LinkedHashMap<>();
        String updated="";
        for(byte[] input:inputs){
            Metadata m=parse(input);
            compatible(result,m);
            for(Plugin p:m.getPlugins()) plugins.putIfAbsent(p.getPrefix(),p);
            if(m.getVersioning()!=null){
                var v=m.getVersioning();
                versions.addAll(v.getVersions());
                if(v.getLastUpdated()!=null && v.getLastUpdated().compareTo(updated)>0) updated=v.getLastUpdated();
            }
        }
        result.setPlugins(new ArrayList<>(plugins.values()));
        if(!versions.isEmpty()){
            var v=new Versioning();
            var sorted=versions.stream().sorted(Comparator.comparing(ComparableVersion::new)).toList();
            v.setVersions(sorted);
            v.setLatest(sorted.getLast());
            sorted.reversed().stream().filter(x->!x.endsWith("-SNAPSHOT")).findFirst().ifPresent(v::setRelease);
            if(!updated.isEmpty()) v.setLastUpdated(updated);
            result.setVersioning(v);
        }
        var out=new ByteArrayOutputStream();
        new MetadataXpp3Writer().write(out,result);
        return out.toByteArray();
    }
}
