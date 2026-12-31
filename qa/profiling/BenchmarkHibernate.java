import java.nio.file.*;
import java.util.*;
import java.util.concurrent.atomic.LongAdder;
import org.aopalliance.intercept.MethodInterceptor;
import org.springframework.aop.framework.Advised;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.springframework.context.*;
import org.springframework.context.event.*;
import tools.jackson.databind.ObjectMapper;

/** QA only. Submit one <phase>.request at a time, wait for the corresponding <phase>.json. */
public final class BenchmarkHibernate implements ApplicationContextInitializer<ConfigurableApplicationContext> {
    private Thread worker;
    private static final LongAdder guards = new LongAdder();
    private static final LongAdder guardNs = new LongAdder();
    private static final LongAdder commitNs = new LongAdder();

    // Attach only inside the disposable benchmark JVM. The first interval includes
    // JDBC and waiting. The second runs from guard return through Spring afterCommit.
    private static void measurePublication(ConfigurableApplicationContext ctx) {
        Advised proxy = (Advised) ctx.getBean("repositoryPersistence");
        proxy.addAdvice((MethodInterceptor) invocation -> {
            if (!invocation.getMethod().getName().equals("guard") ||
                    !Boolean.TRUE.equals(invocation.getArguments()[1])) return invocation.proceed();
            long start = System.nanoTime();
            Object value = invocation.proceed();
            long acquired = System.nanoTime();
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() {
                    long end = System.nanoTime();
                    guards.increment();
                    guardNs.add(acquired-start);
                    commitNs.add(end-acquired);
                }
            });
            return value;
        });
    }

    @Override public void initialize(ConfigurableApplicationContext ctx) {
        String path = System.getProperty("jarbor.qa.hibernate");
        if (path == null || path.isBlank()) return;
        Path dir = Path.of(path).toAbsolutePath();
        ctx.addApplicationListener(event -> {
            if (event.getSource() != ctx) return;
            if (event instanceof ContextRefreshedEvent && worker == null) {
                var stats = ctx.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
                stats.setStatisticsEnabled(true);
                measurePublication(ctx);
                worker = Thread.ofPlatform().daemon().name("benchmark-hibernate").start(() -> serve(dir, stats));
            } else if (event instanceof ContextClosedEvent && worker != null) {
                worker.interrupt();
            }
        });
    }

    private static void serve(Path dir, Statistics stats) {
        try {
            Files.createDirectories(dir);
            ObjectMapper mapper = new ObjectMapper();
            Snapshot previous = new Snapshot(stats);
            try (WatchService watch = dir.getFileSystem().newWatchService()) {
                dir.register(watch, StandardWatchEventKinds.ENTRY_CREATE);
                while (!Thread.currentThread().isInterrupted()) {
                    try (var requests = Files.newDirectoryStream(dir, "*.request")) {
                        for (Path request : requests) {
                            String file = request.getFileName().toString();
                            if (!file.matches("[A-Za-z0-9_-]+[.]request")) continue;
                            String phase = file.substring(0, file.length()-8);
                            Snapshot now = new Snapshot(stats);
                            Path temp = dir.resolve(phase+".part");
                            Files.write(temp, mapper.writeValueAsBytes(now.delta(previous, phase)), StandardOpenOption.CREATE_NEW);
                            Files.delete(request);
                            Files.move(temp, dir.resolve(phase+".json"), StandardCopyOption.ATOMIC_MOVE);
                            previous = now;
                        }
                    }
                    WatchKey key = watch.take();
                    key.pollEvents();
                    if (!key.reset()) throw new IllegalStateException("Probe directory removed");
                }
            }
        } catch (InterruptedException closed) {
            Thread.currentThread().interrupt();
        } catch (Exception ex) {
            ex.printStackTrace();
            try { Files.writeString(dir.resolve("probe.error"), ex.toString()); }
            catch (Exception ignored) {}
        }
    }

    static final class Snapshot {
        final long epochMs = System.currentTimeMillis();
        final Map<String,Long> totals = new LinkedHashMap<>();
        final Map<String,long[]> queries = new TreeMap<>(), entities = new TreeMap<>();

        Snapshot(Statistics s) {
            totals.put("committedGuards",guards.sum());
            totals.put("guardNs",guardNs.sum());
            totals.put("afterGuardToCommitNs",commitNs.sum());
            totals.put("statements",s.getPrepareStatementCount());
            totals.put("queries",s.getQueryExecutionCount());
            totals.put("entityLoads",s.getEntityLoadCount());
            totals.put("entityFetches",s.getEntityFetchCount());
            totals.put("flushes",s.getFlushCount());
            totals.put("sessions",s.getSessionOpenCount());
            totals.put("transactions",s.getTransactionCount());
            totals.put("planHits",s.getQueryPlanCacheHitCount());
            totals.put("planMisses",s.getQueryPlanCacheMissCount());
            for (String text : s.getQueries()) {
                var q = s.getQueryStatistics(text);
                queries.put(text, new long[]{q.getExecutionCount(), q.getExecutionTotalTime(), q.getExecutionRowCount()});
            }
            for (String type : s.getEntityNames()) {
                var e = s.getEntityStatistics(type);
                entities.put(type, new long[]{e.getLoadCount(), e.getFetchCount()});
            }
        }

        Map<String,Object> delta(Snapshot prev, String phase) {
            Map<String,Object> result = new LinkedHashMap<>();
            result.put("phase",phase);
            result.put("epochMs",epochMs);
            result.put("elapsedMs",epochMs-prev.epochMs);
            totals.forEach((name,n) -> result.put(name,n-prev.totals.get(name)));
            result.put("byQuery", diff(queries,prev.queries,"query","count","timeMs","rows"));
            result.put("byEntity", diff(entities,prev.entities,"entity","loads","fetches"));
            return result;
        }

        static List<Map<String,Object>> diff(Map<String,long[]> now, Map<String,long[]> prev, String label, String... columns) {
            List<Map<String,Object>> rows = new ArrayList<>();
            now.forEach((name,current) -> {
                long[] before = prev.getOrDefault(name,new long[columns.length]);
                if (Arrays.equals(before,current)) return;
                Map<String,Object> row = new LinkedHashMap<>();
                row.put(label,name);
                for (int i=0;i<columns.length;i++) row.put(columns[i], current[i]-before[i]);
                rows.add(row);
            });
            return rows;
        }
    }
}
