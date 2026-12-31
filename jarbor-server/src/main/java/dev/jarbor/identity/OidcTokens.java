package dev.jarbor.identity;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifactmodel.Checksums;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.jwk.*;
import com.nimbusds.jwt.SignedJWT;
import java.time.*;
import java.util.*;
import org.springframework.security.oauth2.core.ClaimAccessor;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import tools.jackson.databind.*;
import static java.nio.charset.StandardCharsets.UTF_8;

/** Keep Jarbor's issuer, key and raw claim constraints in addition to the Spring OIDC checks. */
final class OidcTokens {
    private OidcTokens(){}
    static final ObjectReader JSON=Inputs.json.reader()
            .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY,DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    private static void check(boolean valid){if(!valid)throw new IllegalArgumentException("OIDC");}

    static Jwt decode(String token,JsonNode keys,String issuer,String client,String nonce,Instant now){
        try{
            check(token!=null && token.length()<65536);
            var jwt=SignedJWT.parse(token);
            var header=jwt.getHeader();
            check(JWSAlgorithm.RS256.equals(header.getAlgorithm()) && header.getKeyID()!=null && !header.getKeyID().isBlank());
            var matching=JWKSet.parse(keys.toString()).getKeys().stream()
                    .filter(key->header.getKeyID().equals(key.getKeyID())).toList();
            check(matching.size()==1 && matching.getFirst() instanceof RSAKey);
            RSAKey key=(RSAKey)matching.getFirst();
            check(!key.isPrivate() && key.size()>=2048 && (key.getKeyUse()==null || KeyUse.SIGNATURE.equals(key.getKeyUse()))
                    && (key.getAlgorithm()==null || JWSAlgorithm.RS256.equals(key.getAlgorithm()))
                    && (key.getKeyOperations()==null || key.getKeyOperations().contains(KeyOperation.VERIFY)));

            var decoder=NimbusJwtDecoder.withPublicKey(key.toRSAPublicKey()).signatureAlgorithm(SignatureAlgorithm.RS256).build();
            var timestamps=new JwtTimestampValidator(Duration.ZERO);
            timestamps.setClock(Clock.fixed(now,ZoneOffset.UTC));
            decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(timestamps,new JwtIssuerValidator(issuer)));
            var verified=decoder.decode(token);
            // Reject ambiguous or coerced values even when claim conversion would have accepted them.
            validate(JSON.readTree(jwt.getPayload().toBytes()),issuer,client,nonce,now.getEpochSecond());
            return verified;
        }catch(Exception invalid){
            throw new IllegalArgumentException("Ungültiges ID-Token",invalid);
        }
    }

    private static void validate(JsonNode claims,String issuer,String client,String nonce,long time){
        check(issuer.equals(claims.path("iss").stringValue(null)) && nonce.equals(claims.path("nonce").stringValue(null)));
        JsonNode aud=claims.path("aud");
        check(client.equals(aud.stringValue(null)) || (aud.isArray() && aud.size()==1 && client.equals(aud.path(0).stringValue(null))));
        check(!claims.has("azp") || client.equals(claims.path("azp").stringValue(null)));
        long issued=seconds(claims,"iat"),expires=seconds(claims,"exp");
        check(issued>=time-300 && issued<=time+30 && expires>time && expires>issued);
        check(!claims.has("nbf") || seconds(claims,"nbf")<=time);
        String sub=claims.path("sub").stringValue(null);
        check(sub!=null && sub.matches("[ -~]{1,255}") && !sub.isBlank());
    }

    private static long seconds(JsonNode claims,String key){
        JsonNode v=claims.path(key);
        check(v.isIntegralNumber() && v.canConvertToLong());
        return v.longValue();
    }

    record Principal(String name,List<String> groups,Instant expires){}

    static Principal principal(ClaimAccessor claims,String issuer,Instant now){
        var names=new ArrayList<String>();
        if(claims.getClaims().get("groups") instanceof List<?> values && values.size()<=1000){
            for(var item:values){
                if(!(item instanceof String name)){names.clear();break;}
                names.add(name);
            }
        }
        // Never link identities by preferred_username or email.
        String subject=issuer+"\n"+claims.getClaimAsString("sub");
        String id=Base64.getUrlEncoder().withoutPadding().encodeToString(Checksums.digest("sha256").digest(subject.getBytes(UTF_8)));
        long expiry=claims.getClaimAsInstant("exp").getEpochSecond();
        return new Principal("oidc:"+id,List.copyOf(names),Instant.ofEpochSecond(Math.min(expiry,now.getEpochSecond()+900)));
    }
}
