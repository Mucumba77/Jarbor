package dev.jarbor.cli;

import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifactmodel.Checksums;
import tools.jackson.databind.*;
import tools.jackson.databind.json.JsonMapper;
import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;

/** A client only. Never initialize the server, its data directory or its database. */
public final class JarborCli {
    private static final String HELP="""
            Jarbor CLI · Maven-Repositories
            jarbor-cli BEFEHL [Optionen]   ·   Windows: Jarbor-CLI.cmd

              ping                           Verbindung und Anmeldung prüfen
              repos                          Sichtbare Repositories
              search --artifact NAME         Exakte Suche, auch --group, --version,
                                             --classifier und --repos repo1,repo2
              info REPO/PFAD                 Dateidetails oder Ordnerinhalt
              download REPO/PFAD ZIEL        Neue Datei, optional --sha256 HASH
              upload DATEI REPO/PFAD         Eine Datei veröffentlichen (PUT)

            --url BASIS   Server ohne /artifactory, alternativ DEPOT_URL
            --user NAME   Konto, alternativ DEPOT_USERNAME. Passwort aus DEPOT_PASSWORD
            --token       Technischer Zugang aus DEPOT_TOKEN
            --json        Ergebnis für Skripte
            --version     Programmversion
            """;
    private static final Map<String,String> SEARCH=Map.of("group","g","artifact","a","version","v","classifier","c","repos","repos");
    private static final ObjectMapper JSON=JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build();
    private final Map<String,String> options=new LinkedHashMap<>();
    private final List<String> operands=new ArrayList<>();
    private final String command;

    public static int run(String[] args,Map<String,String> env,PrintStream out,PrintStream err){
        try {
            if(args.length==0 || args.length==1 && Set.of("--help","help","-h").contains(args[0])){
                out.print(HELP);
                return 0;
            }
            if(args.length==1 && args[0].equals("--version")){
                out.println("Jarbor CLI "+Objects.toString(JarborCli.class.getPackage().getImplementationVersion(),"Entwicklung"));
                return 0;
            }
            var cli=new JarborCli(args);
            JsonNode result=cli.execute(env);
            out.println(cli.options.containsKey("json")?JSON.writeValueAsString(result):cli.display(result));
            return 0;
        }catch(Failure e){
            err.println(e.getMessage());
            return e.code;
        }catch(IllegalArgumentException e){
            err.println("Ungültiges Argument. Aufruf mit --help prüfen.");
            return 2;
        }catch(FileAlreadyExistsException e){
            err.println("Zieldatei existiert bereits. Anderen Dateinamen wählen.");
        }catch(javax.net.ssl.SSLException e){
            err.println("TLS-Verbindung fehlgeschlagen. Serveradresse und Zertifikat prüfen.");
        }catch(SocketTimeoutException e){
            err.println("Zeitüberschreitung bei der Verbindung.");
        }catch(IOException|tools.jackson.core.JacksonException e){
            err.println("Übertragung fehlgeschlagen. Serveradresse, Antwort und lokalen Dateizugriff prüfen.");
        }
        return 1;
    }

    private static final class Failure extends RuntimeException {
        final int code;
        Failure(int code,String message){super(message);this.code=code;}
    }
    private static void usage(boolean valid,String message){
        if(!valid) throw new Failure(2,message+" Siehe --help.");
    }

    private JarborCli(String[] args){
        command=args[0];
        int count=switch(command){
            case "ping","repos","search" -> 0;
            case "info" -> 1;
            case "upload","download" -> 2;
            default -> throw new Failure(2,"Unbekannter Befehl. Siehe --help.");
        };
        for(int i=1;i<args.length;i++){
            String arg=args[i];
            if(!arg.startsWith("--")){
                operands.add(arg);
                continue;
            }
            String name=arg.substring(2);
            boolean flag=name.equals("json") || name.equals("token");
            usage(flag || name.equals("url") || name.equals("user") || command.equals("search") && SEARCH.containsKey(name)
                    || command.equals("download") && name.equals("sha256"),"Unbekannte Option.");
            usage(!options.containsKey(name),"Option nur einmal angeben.");
            if(!flag) usage(++i<args.length && !args[i].isBlank() && !args[i].startsWith("--"),"Wert für Option fehlt.");
            options.put(name,flag?"":args[i]);
        }
        usage(operands.size()==count && operands.stream().noneMatch(String::isBlank),"Anzahl oder Inhalt der Argumente prüfen.");
        usage(!options.containsKey("sha256") || options.get("sha256").matches("[a-fA-F0-9]{64}"),"Ungültige SHA-256.");
    }

    private String auth(Map<String,String> env){
        String user=options.getOrDefault("user",env.getOrDefault("DEPOT_USERNAME",""));
        String token=env.getOrDefault("DEPOT_TOKEN","");
        boolean byToken=options.containsKey("token");
        usage(!(byToken && options.containsKey("user")),"Entweder --user oder --token angeben.");
        usage(byToken || options.containsKey("user") || token.isEmpty() || user.isEmpty(),"Zugang mit --user oder --token auswählen.");
        if(byToken || user.isEmpty() && !token.isEmpty()){
            usage(token.matches("[!-~]+"),"DEPOT_TOKEN fehlt oder ist ungültig.");
            return "Bearer "+token;
        }
        String password=env.getOrDefault("DEPOT_PASSWORD","");
        usage(!user.isBlank() && !user.contains(":") && !password.isEmpty(),"Benutzername und DEPOT_PASSWORD erforderlich.");
        return "Basic "+Base64.getEncoder().encodeToString((user+":"+password).getBytes(UTF_8));
    }

    private String endpoint(Map<String,String> env){
        var uri=URI.create(options.getOrDefault("url",env.getOrDefault("DEPOT_URL","")));
        usage(uri.getHost()!=null && uri.getRawUserInfo()==null && uri.getRawQuery()==null && uri.getRawFragment()==null
                && Set.of("","/").contains(uri.getRawPath()) && uri.getPort()!=0 && uri.getPort()<=65535,
                "Serveradresse ohne Pfad und Zugangsdaten angeben.");
        usage("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()) &&
                Set.of("127.0.0.1","localhost","[::1]").contains(uri.getHost()),"HTTPS erforderlich, außer auf dem lokalen Rechner.");
        return uri.getScheme()+"://"+uri.getRawAuthority()+"/artifactory/";
    }

    private String remote(String value){
        int slash=value.indexOf('/');
        usage(slash>0 && !value.startsWith("api/") && value.substring(0,slash).matches("[a-z][a-z0-9-]{0,62}"),
                "Repository und Pfad angeben.");
        try{ArtifactPath.validate(value.substring(slash+1));}
        catch(IllegalArgumentException e){throw new Failure(2,"Ungültiger Artefaktpfad.");}
        return value;
    }

    private String search(){
        var query=new StringJoiner("&");
        boolean coordinate=false;
        for(var opt:options.entrySet()){
            String field=SEARCH.get(opt.getKey()),value=opt.getValue();
            if(field==null) continue;
            if(field.equals("repos")){
                usage(value.length()<=2048 && Arrays.stream(value.split(",",-1)).allMatch(s->s.matches("[a-z][a-z0-9-]{0,62}")),
                        "Liste der Repositories prüfen.");
            }else{
                usage(value.matches("[a-zA-Z0-9_+@.~-]{1,512}"),"Ungültige Maven-Koordinate.");
                coordinate=true;
            }
            query.add(field+"="+URLEncoder.encode(value,UTF_8));
        }
        usage(coordinate,"Mindestens eine Maven-Koordinate angeben.");
        return "api/search/gavc?"+query;
    }

    private JsonNode execute(Map<String,String> env)throws IOException {
        String route=switch(command){
            case "ping" -> "api/system/ping";
            case "repos" -> "api/repositories";
            case "search" -> search();
            case "info" -> "api/storage/"+remote(operands.getFirst());
            case "upload" -> remote(operands.getLast());
            default -> remote(operands.getFirst());
        };
        var connection=(HttpURLConnection)URI.create(endpoint(env)+route).toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(120000);
        connection.setUseCaches(false);
        connection.setRequestProperty("Authorization",auth(env));
        try{
            String sent=command.equals("upload")?upload(connection,Path.of(operands.getFirst())):null;
            int status=connection.getResponseCode();
            if(status!=(sent==null?200:201)){
                throw switch(status){
                    case 401,403 -> new Failure(3,"HTTP "+status+" · Anmeldung und Berechtigungen prüfen.");
                    case 404 -> new Failure(4,"HTTP 404 · Repository oder Pfad nicht gefunden.");
                    case 409 -> new Failure(1,"HTTP 409 · Konflikt. Version, Prüfsumme und Zielrichtlinie prüfen.");
                    default -> new Failure(1,"Unerwartete Serverantwort. HTTP "+status);
                };
            }
            try(var in=connection.getInputStream()){
                if(command.equals("download")) return download(in,connection.getHeaderField("X-Checksum-Sha256"));
                int limit=16*1024*1024;
                byte[] data=in.readNBytes(limit+1);
                if(data.length>limit) throw new Failure(1,"Serverantwort zu groß.");
                if(command.equals("ping")){
                    if(!new String(data,UTF_8).strip().equals("OK")) throw new IOException();
                    return JSON.createObjectNode().put("status","OK");
                }
                var result=JSON.readTree(data);
                boolean valid=switch(command){
                    case "repos" -> result.isArray();
                    case "search" -> result.path("results").isArray();
                    default -> result.path("repo").isString() && result.path("path").isString();
                };
                if(!valid) throw new IOException();
                if(sent!=null) verify(sent,result.at("/checksums/sha256").stringValue(""));
                return result;
            }
        }finally{connection.disconnect();}
    }

    private static void verify(String actual,String expected){
        if(!actual.equalsIgnoreCase(expected)) throw new Failure(5,"SHA-256 fehlt oder stimmt nicht überein.");
    }
    private static String hash(InputStream in,OutputStream out)throws IOException{
        var digest=Checksums.digest("sha256");
        new DigestInputStream(in,digest).transferTo(out);
        return HexFormat.of().formatHex(digest.digest());
    }

    private static String upload(HttpURLConnection connection,Path source)throws IOException{
        if(!Files.isRegularFile(source)) throw new Failure(1,"Lokale Datei nicht gefunden.");
        String sha;
        try(var in=Files.newInputStream(source)){sha=hash(in,OutputStream.nullOutputStream());}
        connection.setRequestMethod("PUT");
        connection.setDoOutput(true);
        connection.setFixedLengthStreamingMode(Files.size(source));
        connection.setRequestProperty("Content-Type","application/octet-stream");
        connection.setRequestProperty("X-Checksum-Sha256",sha);
        try(var in=Files.newInputStream(source);var out=connection.getOutputStream()){in.transferTo(out);}
        return sha;
    }

    private JsonNode download(InputStream in,String header)throws IOException{
        Path file=Path.of(operands.getLast()).toAbsolutePath();
        if(Files.exists(file,LinkOption.NOFOLLOW_LINKS)) throw new FileAlreadyExistsException(file.toString());
        Path tmp=Files.createTempFile(file.getParent(),".jarbor-",".part");
        try{
            String sha;
            try(var out=Files.newOutputStream(tmp)){sha=hash(in,out);}
            verify(sha,header);
            if(options.containsKey("sha256")) verify(sha,options.get("sha256"));
            // POSIX rename can replace a destination created between the existence check and rename.
            // Publishing a hard link instead makes creation exclusive even for concurrent CLI runs.
            if(file.getFileSystem().supportedFileAttributeViews().contains("posix")){
                try{Files.createLink(file,tmp);}
                catch(UnsupportedOperationException e){throw new IOException(e);}
            }else Files.move(tmp,file);
            return JSON.createObjectNode().put("file",operands.getLast()).put("sha256",sha);
        }finally{Files.deleteIfExists(tmp);}
    }

    private String display(JsonNode data){
        var lines=new StringJoiner(System.lineSeparator());
        switch(command){
            case "ping" -> lines.add("OK");
            case "repos" -> data.forEach(item->lines.add(item.path("key").asString("")+"  "+item.path("type").asString("")));
            case "search" -> {
                var rows=data.path("results");
                rows.forEach(item->lines.add(item.path("uri").asString("").replaceFirst("^.*/artifactory/api/storage/","")));
                if(rows.size()==1000) lines.add("Ergebnisgrenze erreicht. Suche weiter eingrenzen.");
            }
            case "download" -> lines.add("Gespeichert · "+data.path("file").asString("")).add("SHA-256  "+data.path("sha256").asString(""));
            default -> {
                lines.add(data.path("repo").asString("")+data.path("path").asString(""));
                if(data.has("children")) data.path("children").forEach(child->lines.add(child.path("uri").asString("")+(child.path("folder").booleanValue(false)?"/":"")));
                else lines.add(data.path("size").asString("")+" Bytes").add("SHA-256  "+data.at("/checksums/sha256").asString(""));
            }
        }
        return lines.length()==0?"Keine Treffer.":lines.toString().replaceAll("[\\p{Cc}&&[^\\r\\n]]","?");
    }
}
