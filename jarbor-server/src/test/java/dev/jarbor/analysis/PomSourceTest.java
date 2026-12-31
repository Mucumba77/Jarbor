package dev.jarbor.analysis;

import java.nio.charset.Charset;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static java.nio.charset.StandardCharsets.*;
import static org.junit.jupiter.api.Assertions.*;

class PomSourceTest {
    private static void reject(byte[] data){
        assertEquals(415,assertThrows(ResponseStatusException.class,()->PomSource.decode(data)).getStatusCode().value());
    }

    @Test void literalTextEvenForInvalidMarkup(){
        String text="<project>\r\n\t<!-- encoding=\"ascii\" -->\n<name>Grüße 🐦</name>\r&undefined;\n<broken";
        assertEquals(new PomSource.Decoded("UTF-8",text),PomSource.decode(text.getBytes(UTF_8)));
        assertEquals("",PomSource.decode(new byte[0]).text());
    }

    @Test void byteOrderAndDeclaration(){
        for(var charset:new Charset[]{UTF_16LE,UTF_16BE,UTF_8}){
            String xml="<?xml version='1.0' encoding=\""+charset.name()+"\"?><project>Ö🐦</project>";
            for(String bom:new String[]{"","\ufeff"}){
                assertEquals(new PomSource.Decoded(charset.name(),xml),PomSource.decode((bom+xml).getBytes(charset)));
            }
        }
        String text="<?xml version='1.0' encoding='utf-16'?><project>ä</project>";
        assertEquals(text,PomSource.decode(text.getBytes(UTF_16)).text());
    }

    @Test void singleByteEncodings(){
        for(var charset:new Charset[]{US_ASCII,ISO_8859_1,Charset.forName("windows-1252")}){
            String text="<?xml version='1.0'\n encoding = '"+charset.name()+"'?>\n<project>"
                    +(charset==US_ASCII?"hello":charset==ISO_8859_1?"Grüße":"30 €")+"</project>";
            assertEquals(new PomSource.Decoded(charset.name(),text),PomSource.decode(text.getBytes(charset)));
        }
    }

    @Test void longDeclarationAndTruncatedSource(){
        String declaration="<?xml version='1.0'"+" ".repeat(1100)+"encoding='ISO-8859-1'?>";
        String text=declaration+"<project>Änderungen";
        assertEquals(text,PomSource.decode(text.getBytes(ISO_8859_1)).text());
        String broken="<?xml version='1.0'\n"+" ".repeat(1500);
        assertEquals(broken,PomSource.decode(broken.getBytes(UTF_8)).text());
    }

    @Test void invalidTextNeverSubstitutesOrReinterpretsBytes(){
        reject(new byte[]{(byte)0xc3,0x28});
        reject(new byte[]{(byte)0xff,(byte)0xfe,60});
        reject("pom\0xml".getBytes(UTF_8));
        reject("\ufeff<?xml encoding=\"ISO-8859-1\"?>".getBytes(UTF_8));
        reject("<?xml encoding='UTF-16'?>".getBytes(UTF_8));
        reject("<?xml encoding='UTF-16BE'?>".getBytes(UTF_16LE));
        reject("<?xml encoding='ASCII'?>ü".getBytes(UTF_8));
        reject("<?xml encoding='other'?>".getBytes(UTF_8));
        reject("<?xml-stylesheet encoding='ISO-8859-1'?>ü".getBytes(ISO_8859_1));
    }
}
