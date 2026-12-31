package dev.jarbor.analysis;

import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.*;
import java.util.regex.*;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.*;
import org.xml.sax.helpers.DefaultHandler;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/** One published descriptor. Never run Maven, load parent models or interpolate process values. */
public record PomModel(List<Edge> dependencies,List<String> notes) {
    public record Edge(String groupId,String artifactId,String version,String scope,String type,String classifier,
                boolean optional,boolean managed,List<String> exclusions){}
    private record Key(String group,String artifact,String type,String classifier){}
    private static final Pattern VARIABLE=Pattern.compile("[$][{]([^{}]{1,256})[}]");
    static final int MAX_BYTES=2*1024*1024;

    private static ResponseStatusException tooLarge(){
        return new ResponseStatusException(CONTENT_TOO_LARGE,"POM zu umfangreich. Grenze für Größe, Anzahl oder Länge der Einträge überschritten.");
    }
    static Element document(byte[] bytes){
        if(bytes.length>MAX_BYTES)throw tooLarge();
        try {
            var factory=DocumentBuilderFactory.newDefaultNSInstance();
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING,true);
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl",true);
            factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD,"");
            factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA,"");
            factory.setAttribute("jdk.xml.maxElementDepth",64);
            factory.setAttribute("jdk.xml.elementAttributeLimit",64);
            factory.setXIncludeAware(false);
            factory.setExpandEntityReferences(false);
            var parser=factory.newDocumentBuilder();
            parser.setErrorHandler(new DefaultHandler());
            var root=parser.parse(new ByteArrayInputStream(bytes)).getDocumentElement();
            if("project".equals(root.getLocalName()) && (root.getNamespaceURI()==null ||
                    "http://maven.apache.org/POM/4.0.0".equals(root.getNamespaceURI())))return root;
        }catch(Exception ignored){ /* Never send parser diagnostics or paths to the client. */ }
        throw new ResponseStatusException(BAD_REQUEST,"Die Datei ist keine lesbare Maven-POM.");
    }
    private static List<Element> children(Element parent,String name){
        var result=new ArrayList<Element>();
        if(parent!=null)for(Node n=parent.getFirstChild();n!=null;n=n.getNextSibling()){
            if(n instanceof Element e && Objects.equals(parent.getNamespaceURI(),e.getNamespaceURI())
                    && (name==null||name.equals(e.getLocalName())))result.add(e);
        }
        return result;
    }
    static Element child(Element parent,String name){
        return children(parent,name).stream().findFirst().orElse(null);
    }
    static String raw(Element parent,String name){
        Element e=child(parent,name);
        return e==null?"":e.getTextContent().strip();
    }

    private static class Reader {
        final Map<String,String> values=new HashMap<>();
        final Set<String> notes=new LinkedHashSet<>();
        final Map<Key,Element> managed=new HashMap<>();
        int budget=50000;
        int remainingExclusions=2000;
        String value(Element e,String name){
            String original=raw(e,name);
            if(original.length()>1024)throw tooLarge();
            String text=original;
            for(int i=0;i<10 && text.contains("${");i++){
                var matcher=VARIABLE.matcher(text);
                var out=new StringBuilder();
                while(matcher.find()){
                    if(--budget<0)throw tooLarge();
                    String replacement=values.getOrDefault(matcher.group(1),matcher.group());
                    if(out.length()+replacement.length()>1024)throw tooLarge();
                    matcher.appendReplacement(out,Matcher.quoteReplacement(replacement));
                }
                matcher.appendTail(out);
                if(out.length()>1024)throw tooLarge();
                if(text.contentEquals(out))break;
                text=out.toString();
            }
            if(text.contains("${"))notes.add("Einige Platzhalter sind in dieser POM nicht auflösbar.");
            return text;
        }
        Key key(Element e){
            String type=value(e,"type");
            return new Key(value(e,"groupId"),value(e,"artifactId"),type.isBlank()?"jar":type,value(e,"classifier"));
        }
        Edge edge(Element e){
            Key key=key(e);
            var declaration=managed.get(key);
            String version=value(e,"version"),scope=value(e,"scope");
            if(scope.isEmpty())scope=value(declaration,"scope");
            boolean inherited=version.isEmpty()&&declaration!=null;
            if(inherited)version=value(declaration,"version");
            if(version.isEmpty())notes.add("Für mindestens eine Abhängigkeit fehlt eine lokale Versionsangabe.");
            var exclusions=new ArrayList<String>();
            var exclusionsElement=child(e,"exclusions");
            if(exclusionsElement==null)exclusionsElement=child(declaration,"exclusions");
            for(var ex:children(exclusionsElement,"exclusion")){
                if(exclusions.size()>=100||--remainingExclusions<0)throw tooLarge();
                exclusions.add(value(ex,"groupId")+":"+value(ex,"artifactId"));
            }
            String optional=value(e,"optional");
            if(optional.isEmpty())optional=value(declaration,"optional");
            return new Edge(key.group,key.artifact,version,scope.isEmpty()?"compile":scope,key.type,key.classifier,
                    "true".equalsIgnoreCase(optional),inherited&&!version.isEmpty(),exclusions);
        }
        PomModel read(Element project,MavenCoordinates coords){
            var parent=child(project,"parent");
            if(parent!=null)notes.add("Die übergeordnete POM wird nicht eingelesen.");
            if(child(project,"profiles")!=null)notes.add("Profile werden nicht aktiviert.");
            for(var e:children(child(project,"properties"),null)){
                String v=e.getTextContent().strip();
                if(v.length()<=1024)values.put(e.getLocalName(),v);
            }
            for(String field:List.of("groupId","artifactId","version")){
                String parentValue=raw(parent,field);
                if(!parentValue.isEmpty())values.put("project.parent."+field,parentValue);
                String v=raw(project,field);
                if(v.isEmpty()&&!"artifactId".equals(field))v=parentValue;
                if(v.isEmpty())v=switch(field){
                    case "version" -> coords.version();
                    case "artifactId" -> coords.artifactId();
                    default -> coords.groupId();
                };
                values.put("project."+field,v);
                values.put("pom."+field,v);
            }
            var declarations=children(child(child(project,"dependencyManagement"),"dependencies"),"dependency");
            if(declarations.size()>3000)throw tooLarge();
            for(var e:declarations){
                if("import".equals(value(e,"scope"))){
                    notes.add("Importierte Stücklisten (BOMs) werden nicht ausgewertet.");
                }else managed.put(key(e),e);
            }
            var direct=children(child(project,"dependencies"),"dependency");
            if(direct.size()>250)throw tooLarge();
            return new PomModel(direct.stream().map(this::edge).toList(),List.copyOf(notes));
        }
    }

    public static PomModel read(ObjectFiles files,Storage.Item pom,MavenCoordinates coords)throws IOException{
        if(pom.size()>MAX_BYTES)throw tooLarge();
        return read(files.readVerified(pom.sha256(),pom.size(),MAX_BYTES),coords);
    }

    static PomModel read(byte[] bytes,MavenCoordinates coords){
        return new Reader().read(document(bytes),coords);
    }
}
