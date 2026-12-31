package dev.jarbor.identity;

import dev.jarbor.shared.Inputs;
import dev.jarbor.configuration.Connections;
import dev.jarbor.configuration.OidcSettings;
import jakarta.servlet.http.HttpServletRequest;
import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.http.converter.*;
import org.springframework.security.oauth2.client.authentication.OAuth2LoginAuthenticationToken;
import org.springframework.security.oauth2.client.endpoint.RestClientAuthorizationCodeTokenResponseClient;
import org.springframework.security.oauth2.client.oidc.authentication.OidcAuthorizationCodeAuthenticationProvider;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.web.DefaultOAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.core.*;
import org.springframework.security.oauth2.core.endpoint.*;
import org.springframework.security.oauth2.core.http.converter.OAuth2AccessTokenResponseHttpMessageConverter;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

/** One explicitly configured issuer. No provider tokens are stored in the user's session. */
final class OidcClient {
    record Authorization(ClientRegistration registration,OAuth2AuthorizationRequest request){}
    private final Connections connections;
    private final String issuer,client,secret,profile,redirect;

    OidcClient(Connections connections,String issuer,String client,String secret,String profile,String redirect){
        this.connections=connections;
        this.issuer=issuer;
        this.client=client;
        this.secret=secret;
        this.profile=profile;
        this.redirect=redirect;
    }

    private HttpClient http() throws IOException {
        var builder=HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
                .connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER);
        if(!profile.isEmpty())builder.sslContext(connections.trust(profile));
        return builder.build();
    }

    private URI endpoint(String value){return OidcSettings.endpoint(value,issuer);}

    private static JsonNode readDocument(InputStream in) throws IOException,InterruptedException {
        // A request timeout alone need not cover a streaming body.
        var read=new FutureTask<byte[]>(()->in.readNBytes(524289));
        Thread.ofVirtual().start(read);
        byte[] data;
        try{data=read.get(10,TimeUnit.SECONDS);}
        catch(TimeoutException | ExecutionException e){throw new IOException("OIDC response incomplete",e);}
        finally{read.cancel(true);}
        if(data.length>524288)throw new IOException("OIDC response too large");
        var parsed=OidcTokens.JSON.readTree(data);
        if(!parsed.isObject())throw new IOException("Invalid OIDC document");
        return parsed;
    }

    private JsonNode get(HttpClient http,URI location) throws IOException,InterruptedException {
        connections.checkAddress(location);
        var request=HttpRequest.newBuilder(location).header("Accept","application/json").timeout(Duration.ofSeconds(10)).build();
        var result=http.send(request,HttpResponse.BodyHandlers.ofInputStream());
        try(var in=result.body()){
            if(result.statusCode()!=200)throw new IOException("OIDC endpoint unavailable");
            return readDocument(in);
        }
    }

    @FunctionalInterface interface Browser {
        OAuth2AuthorizationRequest authorize(ClientRegistration registration);
    }

    static Browser browser(HttpServletRequest request){
        return registration->new DefaultOAuth2AuthorizationRequestResolver(id->registration)
                .resolve(request,registration.getRegistrationId());
    }

    Authorization start(Browser browser) throws IOException,InterruptedException {
        JsonNode discovery;
        try(var http=http()){discovery=get(http,endpoint(issuer+"/.well-known/openid-configuration"));}
        if(!issuer.equals(discovery.path("issuer").stringValue(null)))throw new IOException("Invalid issuer");
        var registration=ClientRegistration.withRegistrationId("jarbor")
                .clientId(client).clientSecret(secret).clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_BASIC)
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .clientSettings(ClientRegistration.ClientSettings.builder().requireProofKey(true).build())
                .scope("openid","groups").issuerUri(issuer).redirectUri(redirect)
                .authorizationUri(endpoint(discovery.path("authorization_endpoint").stringValue(null)).toASCIIString())
                .tokenUri(endpoint(discovery.path("token_endpoint").stringValue(null)).toASCIIString())
                .jwkSetUri(endpoint(discovery.path("jwks_uri").stringValue(null)).toASCIIString())
                .build();
        var authorization=Objects.requireNonNull(browser.authorize(registration));
        return new Authorization(registration,authorization);
    }

    // Keep the response size, deadline and strict JSON rules for Spring's token exchange as well.
    private static final class TokenConverter extends OAuth2AccessTokenResponseHttpMessageConverter {
        @Override protected OAuth2AccessTokenResponse readInternal(Class<? extends OAuth2AccessTokenResponse> type,
                                                                  HttpInputMessage input){
            try{
                JsonNode body=readDocument(input.getBody());
                if(body.has("error") || !body.path("id_token").isString() || !body.path("access_token").isString())
                    throw new IOException("Invalid token response");
                var values=Inputs.json.convertValue(body,new tools.jackson.core.type.TypeReference<Map<String,Object>>(){});
                return new DefaultMapOAuth2AccessTokenResponseConverter().convert(values);
            }catch(Exception invalid){
                if(invalid instanceof InterruptedException)Thread.currentThread().interrupt();
                throw new HttpMessageNotReadableException("Invalid OIDC response",input);
            }
        }
    }

    private RestClientAuthorizationCodeTokenResponseClient tokenClient(HttpClient http,URI tokenUri){
        var factory=new JdkClientHttpRequestFactory(http);
        factory.setReadTimeout(Duration.ofSeconds(10));
        var rest=RestClient.builder().requestFactory(factory)
                .requestInterceptor((request,body,execution)->{
                    if(!tokenUri.equals(request.getURI()))throw new IOException("Unexpected token endpoint");
                    connections.checkAddress(tokenUri);
                    return execution.execute(request,body);
                })
                .configureMessageConverters(converters->{
                    converters.addCustomConverter(new FormHttpMessageConverter());
                    converters.addCustomConverter(new TokenConverter());
                })
                .defaultStatusHandler(status->status.value()!=200,(request,response)->{
                    throw new IOException("Token endpoint unavailable");
                }).build();
        var tokens=new RestClientAuthorizationCodeTokenResponseClient();
        tokens.setRestClient(rest);
        return tokens;
    }

    OidcTokens.Principal exchange(Authorization authorization,String state,String code) throws IOException {
        var registration=authorization.registration();
        var response=OAuth2AuthorizationResponse.success(code).redirectUri(redirect).state(state).build();
        var exchange=new OAuth2AuthorizationExchange(authorization.request(),response);
        var metadata=registration.getProviderDetails();
        var nonce=(String)authorization.request().getAdditionalParameters().get("nonce");
        try(var http=http()){
            var provider=new OidcAuthorizationCodeAuthenticationProvider(
                    tokenClient(http,endpoint(metadata.getTokenUri())),new OidcUserService());
            provider.setJwtDecoderFactory(ignored->token->{
                try{
                    var keys=get(http,endpoint(metadata.getJwkSetUri()));
                    return OidcTokens.decode(token,keys,issuer,client,nonce,Instant.now());
                }catch(Exception invalid){
                    if(invalid instanceof InterruptedException)Thread.currentThread().interrupt();
                    throw new JwtException("Invalid OIDC identity");
                }
            });
            var login=new OAuth2LoginAuthenticationToken(registration,exchange);
            var authenticated=Objects.requireNonNull(provider.authenticate(login));
            var user=(OidcUser)authenticated.getPrincipal();
            return OidcTokens.principal(user.getIdToken(),issuer,Instant.now());
        }
    }
}
