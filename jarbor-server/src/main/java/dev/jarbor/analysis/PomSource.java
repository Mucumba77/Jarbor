package dev.jarbor.analysis;

import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.Locale;
import java.util.regex.Pattern;
import org.springframework.web.server.ResponseStatusException;

import static java.nio.charset.StandardCharsets.*;
import static org.springframework.http.HttpStatus.*;

/** Read source as plain text, including incomplete XML. Do not resolve entities, models or URLs. */
public record PomSource(String repo,String path,String sha256,long size,String encoding,String text) {
    private static final Pattern ENCODING=Pattern.compile("\\sencoding\\s*=\\s*(['\"])([^'\"]+)\\1");

    public static PomSource read(ObjectFiles files,Storage.Item item){
        if(item.size()>PomModel.MAX_BYTES)
            throw new ResponseStatusException(CONTENT_TOO_LARGE,"Die Quelltextansicht unterstützt POMs bis 2 MiB.");
        try{
            var decoded=decode(files.readVerified(item.sha256(),item.size(),PomModel.MAX_BYTES));
            return new PomSource(item.repo(),item.path(),item.sha256(),item.size(),decoded.encoding,decoded.text);
        }catch(IOException e){
            throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Die gespeicherte POM ist derzeit nicht lesbar.");
        }
    }

    record Decoded(String encoding,String text){}
    static Decoded decode(byte[] bytes){
        Charset detected=null;
        int skip=0;
        if(bytes.length>=3 && bytes[0]==(byte)0xef && bytes[1]==(byte)0xbb && bytes[2]==(byte)0xbf){
            detected=UTF_8;
            skip=3;
        }else if(bytes.length>=2){
            int prefix=Short.toUnsignedInt(ByteBuffer.wrap(bytes).getShort());
            switch(prefix){
                case 0xfeff -> {detected=UTF_16BE;skip=2;}
                case 0xfffe -> {detected=UTF_16LE;skip=2;}
                case 0x003c -> detected=UTF_16BE;
                case 0x3c00 -> detected=UTF_16LE;
            }
        }
        // Only inspect the declaration. An encoding attribute in the project is ordinary content.
        Charset probe=detected==null?ISO_8859_1:detected;
        String start=new String(bytes,skip,Math.min(1024,bytes.length-skip),probe);
        Charset charset=detected==null?UTF_8:detected;
        if(start.startsWith("<?xml") && start.length()>5 && Character.isWhitespace(start.charAt(5))){
            int end=start.indexOf("?>");
            if(end<0 && bytes.length-skip>1024){
                start=new String(bytes,skip,bytes.length-skip,probe);
                end=start.indexOf("?>");
            }
            var match=ENCODING.matcher(start.substring(0,end<0?start.length():end));
            if(match.find()){
                charset=switch(match.group(2).toUpperCase(Locale.ROOT)){
                    case "UTF-8","UTF8" -> UTF_8;
                    case "US-ASCII","ASCII" -> US_ASCII;
                    case "ISO-8859-1","ISO_8859-1" -> ISO_8859_1;
                    case "WINDOWS-1252","CP1252" -> Charset.forName("windows-1252");
                    case "UTF-16","UTF-16LE","UTF-16BE" -> {
                        if(detected!=UTF_16BE && detected!=UTF_16LE)throw unsupported();
                        if(!match.group(2).equalsIgnoreCase("UTF-16") && !match.group(2).equalsIgnoreCase(detected.name()))
                            throw unsupported();
                        yield detected;
                    }
                    default -> throw unsupported();
                };
                if(detected!=null && !detected.equals(charset))throw unsupported();
            }
        }
        try{
            String text=charset.newDecoder().decode(ByteBuffer.wrap(bytes,skip,bytes.length-skip)).toString();
            if(text.chars().anyMatch(c->c<32 && c!='\t' && c!='\r' && c!='\n'))throw unsupported();
            return new Decoded(charset.name(),text);
        }catch(CharacterCodingException e){throw unsupported();}
    }

    private static ResponseStatusException unsupported(){
        return new ResponseStatusException(UNSUPPORTED_MEDIA_TYPE,
                "Die POM enthält ungültige Textdaten oder eine nicht unterstützte Zeichenkodierung.");
    }
}
