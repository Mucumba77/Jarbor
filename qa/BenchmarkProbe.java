import java.io.BufferedWriter;
import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.concurrent.TimeUnit;
import javax.management.JMException;
import javax.management.MBeanServer;
import javax.management.ObjectName;

/** QA only. -javaagent:probe.jar=run.csv -Dspring.datasource.hikari.register-mbeans=true */
public final class BenchmarkProbe {
    private static final long PERIOD_NS=TimeUnit.MILLISECONDS.toNanos(100);
    private static final String HEADER="epochMs,heapUsedBytes,heapCommittedBytes,heapMaxBytes,"
            +"gcCount,gcTimeMs,processCpuNs,pools,active,idle,total,waiting";
    private static final boolean TIMINGS=Boolean.getBoolean("jarbor.qa.pool");
    private static long acquires,acquireNs,returns,usageMs,timeouts,transactions,transactionNs;
    public static synchronized void transaction(long ns){transactions++;transactionNs+=ns;}

    // Called by the optional tracker in the Spring Boot application class loader.
    // Copy related totals together. No I/O or JMX calls inside these short sections.
    public static synchronized void acquired(long nanos){acquires++;acquireNs+=nanos;}
    public static synchronized void returned(long millis){returns++;usageMs+=millis;}
    public static synchronized void timedOut(){timeouts++;}
    private static synchronized String timings(){
        return ","+acquires+","+acquireNs+","+returns+","+usageMs+","+timeouts+","+transactions+","+transactionNs;
    }

    public static void premain(String output) throws IOException {
        if(output==null || output.isBlank())throw new IllegalArgumentException("CSV-Ausgabepfad fehlt.");
        var writer=Files.newBufferedWriter(Path.of(output),StandardOpenOption.CREATE_NEW);
        writer.write(HEADER);
        if(TIMINGS)writer.write(",acquires,acquireNs,returns,usageMs,timeouts,transactions,transactionNs");
        writer.newLine();
        writer.flush();
        Thread.ofPlatform().name("benchmark-probe").daemon().start(()->sample(writer));
    }

    private static void sample(BufferedWriter writer){
        try(writer){
            var server=ManagementFactory.getPlatformMBeanServer();
            var hikari=new ObjectName("com.zaxxer.hikari:*");
            var memory=ManagementFactory.getMemoryMXBean();
            var collectors=ManagementFactory.getGarbageCollectorMXBeans();
            var os=ManagementFactory.getOperatingSystemMXBean();
            long next=System.nanoTime();
            while(!Thread.currentThread().isInterrupted()){
                long now=System.currentTimeMillis();
                var heap=memory.getHeapMemoryUsage();
                long count=0,time=0;
                for(var gc:collectors){
                    long n=gc.getCollectionCount(),ms=gc.getCollectionTime();
                    count=count<0 || n<0?-1:count+n;
                    time=time<0 || ms<0?-1:time+ms;
                }
                long cpu=os instanceof com.sun.management.OperatingSystemMXBean process
                        ?process.getProcessCpuTime():-1;
                writer.write(now+","+heap.getUsed()+","+heap.getCommitted()+","+heap.getMax()+","
                        +count+","+time+","+cpu+","+pools(server,hikari));
                if(TIMINGS)writer.write(timings());
                writer.newLine();
                writer.flush();
                // Skip missed ticks after a pause instead of recording a burst of duplicate samples.
                long elapsed=System.nanoTime()-next;
                next+=(elapsed/PERIOD_NS+1)*PERIOD_NS;
                TimeUnit.NANOSECONDS.sleep(next-System.nanoTime());
            }
        }catch(InterruptedException interrupted){
            Thread.currentThread().interrupt();
        }catch(IOException | JMException e){
            System.err.println("Benchmark-Probe abgebrochen: "+e);
        }
    }

    private static String pools(MBeanServer server,ObjectName hikari){
        int pools=0,active=0,idle=0,total=0,waiting=0;
        try{
            for(var name:server.queryNames(hikari,null)){
                String type=name.getKeyProperty("type");
                // Hikari's original and new ObjectName formats. Exclude PoolConfig.
                if(type==null || !(type.equals("Pool") || type.startsWith("Pool (")))continue;
                pools++;
                active+=(Integer)server.getAttribute(name,"ActiveConnections");
                idle+=(Integer)server.getAttribute(name,"IdleConnections");
                total+=(Integer)server.getAttribute(name,"TotalConnections");
                waiting+=(Integer)server.getAttribute(name,"ThreadsAwaitingConnection");
            }
        }catch(JMException | RuntimeException unavailable){
            // A pool can be deregistered between discovery and the attribute reads.
            return "-1,-1,-1,-1,-1";
        }
        return pools==0?"0,-1,-1,-1,-1":pools+","+active+","+idle+","+total+","+waiting;
    }
}
