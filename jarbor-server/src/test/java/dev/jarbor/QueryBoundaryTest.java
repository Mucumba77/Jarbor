package dev.jarbor;

import com.sun.source.tree.*;
import com.sun.source.util.JavacTask;
import com.sun.source.util.TreeScanner;
import jakarta.persistence.Column;
import jakarta.persistence.Table;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.regex.Pattern;
import javax.tools.ToolProvider;
import org.hibernate.annotations.Immutable;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

/** ArchUnit sees type references, but not a relation embedded in a query string. */
class QueryBoundaryTest {
    private static final Map<String,String> TABLES=Map.of(
            "analysis","pom_worker",
            "artifacts","artifacts purged_paths trash_batches trash_files",
            "audit","events",
            "builds","builds build_files build_promotions release_checks release_proofs",
            "configuration","depot_setup",
            "identity","accounts user_groups memberships permissions tokens oidc_logins",
            "maven","retrievals",
            "operations","storage_policy orphan_observations maintenance_runs integrity_history integrity_plan "+
                    "integrity_report monitor_alerts monitor_policy monitor_samples backup_files backup_jobs backup_policy",
            "repositories","repos deleted_repos",
            "webhooks","webhooks webhook_events");

    // Explicit, minimal read models. Verify column names and Java types against the owning entity below.
    private record Projection(String table,Set<String> fields){}
    private static final Map<String,Projection> READS=Map.of(
            "configuration.RecoveryBinding",new Projection("storage_policy",Set.of("singleton","bound","storeId")),
            "configuration.RecoveryReceipt",new Projection("events",Set.of("id","action","repo","path","actor")),
            "audit.PurgeSource",new Projection("trash_batches",Set.of("id","repo","path","deleted")));

    // See docs/QS-Datenzugriffe-4.0.md. An additional native entry point must be reviewed explicitly.
    private static final Set<String> NATIVE_ANNOTATIONS=Set.of(
            "ArtifactStore.accepts","ArtifactStore.remember",
            "MavenIndexPersistence.updateMissing","UsageStore.indexBatch",
            "ReleaseStore.lockForUpdate","ReleaseStore.lockForApproval","ReleaseStore.proof","SetupStore.lockStep",
            "AccountStore.lockChanges","AccountStore.lockPublication","OidcLoginStore.session",
            "MaintenanceStore.interruptCleanup","MaintenanceStore.runs",
            "RepositoryStore.routes",
            "RepositoryStore.lockCatalog","RepositoryStore.lockExclusive",
            "EventStore.claim","WebhookStore.lockCreation","WebhookStore.lock");

    // Count each call, including several fragments or cursor operations in the same method.
    private static final Map<String,Integer> SQL_CALLS=Map.ofEntries(
            Map.entry("createNativeQuery:ArtifactNative.rows",1),
            Map.entry("createNativeQuery:ArtifactNative.stream",1),
            Map.entry("createNativeQuery:ArtifactNative.count",1),
            Map.entry("createNativeQuery:ArtifactNative.customPlan",1),
            Map.entry("createNativeQuery:ArtifactInspectionQueries.fetch",1),
            Map.entry("createNativeQuery:RetrievalQueriesImpl.append",1),
            Map.entry("createNativeMutationQuery:ArtifactInspectionQueries.inspect",2), // DECLARE and CLOSE
            Map.entry("sql:PomQueries.mainPom",1),
            Map.entry("sql:PomQueries.matches",1),
            Map.entry("sql:PomQueries.consumers",1),
            Map.entry("sql:RetrievalQueriesImpl.visible",1),
            Map.entry("sql:RetrievalQueriesImpl.search",2),
            Map.entry("sql:RetrievalQueriesImpl.window",1));

    private static final Pattern RELATION=Pattern.compile(
            "(?i)\\b(from|join|update(?:\\s+versioned)?|into|table|truncate|delete(?:\\s+from)?)\\s+(?:only\\s+)?(?:[\\w\"]+\\.)*\"?(\\w+)");
    private static String column(Field f){
        var column=f.getAnnotation(Column.class);
        return column==null || column.name().isEmpty()?f.getName():column.name();
    }

    @Test void featureQueriesStayWithinTheirModel() throws Exception {
        var owners=new HashMap<String,String>();
        TABLES.forEach((module,tables)->{
            for(var name:tables.split(" "))assertNull(owners.put(name,module),name);
        });
        var expected=new TreeSet<>(owners.keySet());
        expected.remove("release_proofs"); // No primary key. Only the append operation in ReleaseStore is supported.
        var root=Path.of("src/main/java/dev/jarbor");
        var files=new ArrayList<Path>();
        var entities=new HashMap<String,Class<?>>();
        var projections=new HashMap<String,Class<?>>();
        for(var module:JarborModules.FEATURES){
            try(var paths=Files.walk(root.resolve(module))){
                for(var path:paths.filter(p->p.toString().endsWith(".java")).toList()){
                    files.add(path);
                    if(!path.getParent().endsWith("persistence"))continue;
                    var simple=path.getFileName().toString().replace(".java","");
                    var type=Class.forName("dev.jarbor."+module+".internal.persistence."+simple,false,getClass().getClassLoader());
                    var mapping=type.getAnnotation(Table.class);
                    if(mapping==null)continue;
                    owners.put(simple.toLowerCase(Locale.ROOT),module);
                    String key=module+"."+simple;
                    if(READS.containsKey(key)){
                        assertEquals(READS.get(key).table(),mapping.name());
                        assertTrue(type.isAnnotationPresent(Immutable.class),key);
                        projections.put(key,type);
                    }else{
                        assertEquals(module,owners.get(mapping.name()),key);
                        assertNull(entities.put(mapping.name(),type),key);
                    }
                }
            }
        }
        assertEquals(expected,entities.keySet());
        assertEquals(READS.keySet(),projections.keySet());
        for(var entry:projections.entrySet()){
            var contract=READS.get(entry.getKey());
            var source=entities.get(contract.table());
            var names=new HashSet<String>();
            for(var field:entry.getValue().getDeclaredFields()){
                names.add(field.getName());
                var original=source.getDeclaredField(field.getName());
                assertEquals(original.getType(),field.getType());
                assertEquals(column(original),column(field));
            }
            assertEquals(contract.fields(),names,entry.getKey());
        }
        var actual=new ArrayList<String>();
        var compiler=ToolProvider.getSystemJavaCompiler();
        try(var manager=compiler.getStandardFileManager(null,null,StandardCharsets.UTF_8)){
            var task=(JavacTask)compiler.getTask(null,manager,null,List.of("-proc:none"),null,
                    manager.getJavaFileObjectsFromPaths(files));
            for(var unit:task.parse()){
                String module=unit.getPackageName().toString().split("\\.")[2];
                String file=Path.of(unit.getSourceFile().toUri()).getFileName().toString().replace(".java","");
                new Statements(module,file,owners,actual).scan(unit,null);
            }
        }
        var reviewed=new ArrayList<>(NATIVE_ANNOTATIONS);
        SQL_CALLS.forEach((name,count)->reviewed.addAll(Collections.nCopies(count,name)));
        assertEquals(reviewed.stream().sorted().toList(),actual.stream().sorted().toList());
    }

    @Test void foreignQueriesAndMutationsOfReadModelsAreRejected(){
        var visitor=new Statements("audit","AuditStore",Map.of("artifacts","artifacts","artifactentity","artifacts"),new ArrayList<>());
        for(String sql:List.of("select count(*) from public.artifacts","select b from B b join ArtifactEntity a on a.path=b.path",
                "delete ArtifactEntity", "update versioned ArtifactEntity set size=0","delete from PurgeSource",
                "insert into PurgeSource (id) values (:id)")){
            assertThrows(AssertionError.class,()->visitor.check(sql),sql);
        }
        visitor.check("insert into AuditEvent (repo) select b.repo from PurgeSource b");
    }

    // Visit real Java string literals (including text blocks), ignoring comments and escaped quotes.
    private static final class Statements extends TreeScanner<Void,String> {
        final String module,file;
        final Map<String,String> owners;
        final List<String> natives;

        Statements(String module,String file,Map<String,String> owners,List<String> natives){
            this.module=module;
            this.file=file;
            this.owners=owners;
            this.natives=natives;
        }
        @Override public Void visitMethod(MethodTree method,String ignored){
            return super.visitMethod(method,file+"."+method.getName());
        }
        @Override public Void visitAnnotation(AnnotationTree annotation,String method){
            var name=annotation.getAnnotationType().toString();
            if(name.endsWith("NativeQuery") || name.endsWith("Query") &&
                    annotation.getArguments().stream().anyMatch(a->a.toString().startsWith("nativeQuery = true")))
                natives.add(method);
            return super.visitAnnotation(annotation,method);
        }
        @Override public Void visitMethodInvocation(MethodInvocationTree call,String method){
            var name=call.getMethodSelect() instanceof MemberSelectTree select
                    ? select.getIdentifier().toString() : call.getMethodSelect().toString();
            if(name.startsWith("createNative") || name.equals("sql"))natives.add(name+":"+method);
            return super.visitMethodInvocation(call,method);
        }
        @Override public Void visitLiteral(LiteralTree literal,String method){
            if(literal.getValue() instanceof String sql)check(sql);
            return null;
        }
        void check(String sql){
            var match=RELATION.matcher(sql);
            while(match.find()){
                var relation=match.group(2);
                var owner=owners.get(relation.toLowerCase(Locale.ROOT));
                if(owner!=null)assertEquals(module,owner,file+" references "+relation);
                if(READS.containsKey(module+"."+relation))
                    assertTrue(Set.of("from","join").contains(match.group(1).toLowerCase(Locale.ROOT)),file+" writes "+relation);
            }
        }
    }
}
