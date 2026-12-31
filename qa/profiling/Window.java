import java.nio.file.Path;
import java.util.*;
import jdk.jfr.consumer.*;

/** Print only method names and counters, never event payloads, paths or socket addresses. */
public class Window {
    private static final Map<String, Map<String, Long>> totals = new TreeMap<>();

    private static void add(String metric, String key, long weight) {
        totals.computeIfAbsent(metric, k -> new TreeMap<>()).merge(key, weight, Long::sum);
    }

    private static String library(String name) {
        if (name.startsWith("dev.jarbor.") || name.startsWith("dev.depot.")) return "app";
        if (name.startsWith("java.") || name.startsWith("jdk.") || name.startsWith("sun.")) return null;
        for (String part : List.of("org.hibernate", "org.postgresql", "org.springframework.data",
                "org.springframework.transaction", "org.springframework.security", "org.springframework.aop",
                "org.springframework", "org.apache", "com.zaxxer", "tools.jackson", "com.fasterxml")) {
            if (name.startsWith(part + ".")) return part;
        }
        return null;
    }

    private static void sample(RecordedEvent event, String kind, long weight) {
        add("weight", kind, weight);
        var trace = event.getStackTrace();
        if (trace == null) return;
        boolean driver = false, orm = false;
        String direct = null;
        String library = null;
        Set<String> seen = new HashSet<>();
        for (var frame : trace.getFrames()) {
            var method = frame.getMethod();
            if (method == null) continue;
            String name = method.getType().getName() + "." + method.getName();
            if (kind.equals("ObjectAllocationSample")) {
                if (!orm && (name.startsWith("org.postgresql.") || name.startsWith("com.zaxxer.hikari."))) {
                    driver = true;
                }
                if (!orm && name.startsWith("org.hibernate.")) {
                    orm = true;
                    if (!driver) add("orm.first", name, weight);
                }
                if (orm && !driver && name.startsWith("dev.jarbor.") && seen.add("orm.caller")) {
                    add("orm.caller", name, weight);
                }
            }
            if (name.contains("$$") || name.contains(".$Proxy")) continue;
            String group = library(name);
            if (group == null) continue;
            if (library == null) library = group;
            if (group.equals("app")) {
                if (direct == null) direct = name;
                if (seen.add(name)) add(kind + ".inclusive", name, weight);
            }
            if (seen.add(group)) add(kind + ".present", group, weight);
        }
        add(kind + ".nearest", library == null ? "other" : library, weight);
        add(kind + ".direct", direct == null ? "other" : direct, weight);
    }

    public static void main(String[] args) throws Exception {
        long from = Long.parseLong(args[1]), to = Long.parseLong(args[2]);
        try (var recording = new RecordingFile(Path.of(args[0]))) {
            while (recording.hasMoreEvents()) {
                var event = recording.readEvent();
                String kind = event.getEventType().getName().substring(4);
                if (kind.equals("DataLoss")) throw new IllegalStateException("JFR data loss");
                long time = event.getStartTime().toEpochMilli();
                if (time < from || time >= to) continue;
                add("count", kind, 1);
                switch (kind) {
                    case "ExecutionSample", "NativeMethodSample" -> sample(event, kind, 1);
                    case "ObjectAllocationSample" -> {
                        long w = event.getLong("weight");
                        add("allocated", event.getClass("objectClass").getName(), w);
                        sample(event, kind, w);
                    }
                    default -> sample(event, kind, event.getDuration().toNanos());
                }
            }
        }
        totals.forEach((metric, groups) -> groups.entrySet().stream()
            .sorted(Map.Entry.<String,Long>comparingByValue().reversed()).limit(30)
            .forEach(entry -> System.out.println(metric + "\t" + entry.getKey() + "\t" + entry.getValue())));
    }
}
