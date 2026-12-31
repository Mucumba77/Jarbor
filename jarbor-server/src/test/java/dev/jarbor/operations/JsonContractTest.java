package dev.jarbor.operations;

import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.RepoOptions;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.jackson.autoconfigure.JacksonAutoConfiguration;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;

class JsonContractTest {
    private final ApplicationContextRunner context=new ApplicationContextRunner()
            .withInitializer(new ConfigDataApplicationContextInitializer())
            .withConfiguration(AutoConfigurations.of(JacksonAutoConfiguration.class));

    @Test void existingIntegrityReportRetainsIsoTimestamps(){
        String report="""
                {"id":"3e5b3e92-f84c-4535-8ac8-259cc55f9217","status":"completed",
                 "started":"2026-03-29T01:00:00Z","finished":"2026-03-29T01:00:01Z",
                 "total":2,"checked":2,"bytesRead":42,"errors":0,"issues":[],"message":""}
                """;
        context.run(ctx->{
            var json=ctx.getBean(JsonMapper.class);
            var job=json.readValue(report,Integrity.Job.class);
            assertEquals(Instant.parse("2026-03-29T01:00:00Z"),job.started());
            assertEquals(json.readTree(report),json.readTree(json.writeValueAsBytes(job)));
        });
    }

    @Test void repositoryOptionsStayFlatAndCredentialsRemainPrivate(){
        var repo=new Catalog.Repo("sample","remote","both","https://example.org",List.of(),
                false,0,0,true,1,RepoOptions.DEFAULT,"test-secret",UUID.randomUUID());
        context.run(ctx->{
            var json=ctx.getBean(JsonMapper.class);
            var data=json.readTree(json.writeValueAsBytes(repo));
            assertTrue(data.path("hasSecret").booleanValue());
            assertFalse(data.path("staleOnError").booleanValue());
            assertFalse(data.has("options"));
            assertFalse(data.has("credential"));
            assertFalse(data.has("instanceId"));
            assertFalse(data.toString().contains("test-secret"));
        });
    }
}
