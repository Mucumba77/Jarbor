package dev.jarbor.maven;

import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import java.time.Instant;
import java.util.*;

/** A single authenticated Maven request. Never retain credentials, headers, URLs or exception text. */
final class Resolution {
    enum Result {
        LOCAL, CACHE, REMOTE, OFFLINE, STALE, MISS, NEGATIVE, OFFLINE_MISS,
        DENIED, DISABLED, FILTERED, PRIVATE, ERROR, ACCEPTED
    }
    record Step(String repo,String type,long revision,UUID instanceId,boolean metadata,Result result,String access){}
    final long start=System.nanoTime();
    final Instant time=Instant.now();
    final String actor,identity,method,repo,path,checksum;
    final List<Step> steps=new ArrayList<>();
    boolean virtual,stale;
    String rule="DIRECT",source="",sha256="";

    Resolution(Access.User user,String method,String repo,String path,String checksum){
        this.actor=user.name();
        this.identity=user.tokenId()==null?"account":"token";
        this.method=method;
        this.repo=repo;
        this.path=path;
        this.checksum=checksum;
    }

    void target(Catalog.Repo target){
        virtual=target.virtual();
        if(virtual){
            if(ArtifactPath.snapshot(path))rule=ArtifactPath.metadata(path)?"FIRST":"SNAPSHOT";
            else rule=ArtifactPath.metadata(path)?"METADATA":"FIRST";
        }
    }

    static String access(Rights rights,String key,String file){
        if(!rights.scoped())return switch(rights.role()){
            case "admin" -> "Administrator";
            case "deploy" -> "Globaler Schreib- und Lesezugriff";
            default -> "Globaler Lesezugriff";
        };
        return rights.rules().stream().filter(r->r.applies(key,file)).findFirst()
                .map(Rights.Rule::label).orElse("Keine passende Lesefreigabe");
    }

    void step(Catalog.Repo member,String file,Result result,Rights rights){
        steps.add(new Step(member.key(),member.type(),member.revision(),member.instanceId(),
                !file.equals(path),result,access(rights,member.key(),file)));
    }

    void selected(Resolver.Hit hit,String hash){
        stale=hit.stale();
        sha256=hash;
        if(hit.merged()!=null){
            rule="MERGE";
            source="merged";
        }else source=hit.item().repo();
    }

    String outcome(int status){
        if(status==404){
            boolean blocked=steps.stream().anyMatch(s->switch(s.result){
                case DENIED, FILTERED, PRIVATE -> true;
                default -> false;
            });
            boolean missed=steps.stream().anyMatch(s->switch(s.result){
                case MISS, OFFLINE_MISS, NEGATIVE -> true;
                default -> false;
            });
            return blocked&&!missed?"DENIED":"MISS";
        }
        if(status>=400 || source.isEmpty())return "ERROR";
        if(rule.equals("MERGE"))return "MERGED";
        return steps.stream().filter(s->!s.metadata && s.repo.equals(source))
                .map(s->s.result.name()).findFirst().orElse("ERROR");
    }

    // Only physical contributors to the returned body. A metadata probe does not supply the JAR.
    List<String> sources(){
        if(source.isEmpty())return List.of();
        if(!rule.equals("MERGE"))return List.of(source);
        return steps.stream().filter(s->!s.metadata && switch(s.result){
            case LOCAL,CACHE,REMOTE,OFFLINE,STALE -> true;
            default -> false;
        }).map(Step::repo).toList();
    }
}
