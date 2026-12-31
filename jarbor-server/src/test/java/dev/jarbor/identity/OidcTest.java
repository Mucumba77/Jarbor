package dev.jarbor.identity;

import dev.jarbor.shared.Inputs;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;
import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.*;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class OidcTest {
    private static final Instant NOW=Instant.parse("2026-03-29T01:00:00Z");
    private static final long TIME=NOW.getEpochSecond();
    private static final String ISSUER="https://accounts.example.org",CLIENT="jarbor",NONCE="qa-nonce";
    private static RSAKey key;
    private static JsonNode keys;

    @BeforeAll static void generateKey() throws Exception {
        key=new RSAKeyGenerator(2048).keyID("qa-key").generate();
        keys=Inputs.json.readTree(new JWKSet(key.toPublicJWK()).toString());
    }

    private ObjectNode claims(){
        var claims=Inputs.json.createObjectNode().put("iss",ISSUER).put("aud",CLIENT).put("sub","user-1")
                .put("nonce",NONCE).put("iat",TIME-10).put("exp",TIME+60).put("preferred_username","admin");
        claims.putArray("groups").add("engineering");
        return claims;
    }

    private OidcTokens.Principal verify(ObjectNode claims,String issuer) throws Exception {
        var header=new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(key.getKeyID()).build();
        var token=new JWSObject(header,new Payload(claims.toString()));
        token.sign(new RSASSASigner(key));
        var verified=OidcTokens.decode(token.serialize(),keys,issuer,CLIENT,NONCE,NOW);
        return OidcTokens.principal(verified,issuer,NOW);
    }
    private OidcTokens.Principal verify(ObjectNode claims) throws Exception {return verify(claims,ISSUER);}
    private void reject(ObjectNode claims){
        assertThrows(IllegalArgumentException.class,()->verify(claims));
    }

    @Test void onlyOneAudienceAndMatchingAuthorizedParty() throws Exception {
        assertEquals(List.of("engineering"),verify(claims()).groups());
        var single=claims().put("azp",CLIENT);
        single.putArray("aud").add(CLIENT);
        assertEquals(verify(claims()),verify(single));
        single.withArray("aud").add("another-client");
        reject(single);
        reject(claims().put("azp","another-client"));
        reject(claims().put("aud","another-client").put("azp",CLIENT));
    }

    @Test void nonStringIdentityClaimsAreRejected(){
        var invalid=claims();
        invalid.putArray("aud").add(42);
        reject(invalid);
        reject(claims().put("sub",42));
        reject(claims().putNull("azp"));
    }

    @Test void timeBoundsAndSessionLifetime() throws Exception {
        assertEquals(NOW.plusSeconds(1),verify(claims().put("iat",TIME-300).put("exp",TIME+1).put("nbf",TIME)).expires());
        assertEquals(NOW.plusSeconds(900),verify(claims().put("iat",TIME+30).put("exp",TIME+3600)).expires());
        reject(claims().put("iat",TIME-301));
        reject(claims().put("iat",TIME+31));
        reject(claims().put("nbf",TIME+1));
        reject(claims().put("exp",TIME));
        reject(claims().put("iat",TIME+10).put("exp",TIME+10));
        reject(claims().put("exp",String.valueOf(TIME+60)));
    }

    @Test void identityUsesIssuerAndSubjectOnly() throws Exception {
        var name=verify(claims()).name();
        assertTrue(name.startsWith("oidc:"));
        assertEquals(name,verify(claims().put("preferred_username","renamed").put("email","changed@example.org")).name());
        assertNotEquals(name,verify(claims().put("sub","user-2")).name());
        String other=ISSUER+"/second";
        assertNotEquals(name,verify(claims().put("iss",other),other).name());
        reject(claims().put("iss",other));
        reject(claims().put("sub"," "));
        reject(claims().put("sub","user\nname"));
        reject(claims().put("sub","u".repeat(256)));
    }

    @Test void invalidGroupClaimDoesNotKeepPartialGrants() throws Exception {
        var mixed=claims();
        mixed.withArray("groups").add(42);
        assertTrue(verify(mixed).groups().isEmpty());
        assertTrue(verify(claims().put("groups","engineering")).groups().isEmpty());
    }
}
