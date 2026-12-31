import java.nio.file.*;
import java.sql.*;
import java.util.*;
import java.util.regex.*;

/** PG17, disposable Jarbor benchmark only. No reset and no raw SQL in output. */
class Profile {
    static final String[] NAMES=("calls plans execMs planMs rows hits reads dirty written tempRead tempWritten "+
            "readMs writeMs tempReadMs tempWriteMs walBytes").split(" ");
    static final String STATS="""
        select queryid::text,query,stats_since,calls,plans,total_exec_time,total_plan_time,rows,
               shared_blks_hit,shared_blks_read,shared_blks_dirtied,shared_blks_written,temp_blks_read,temp_blks_written,
               shared_blk_read_time,shared_blk_write_time,temp_blk_read_time,temp_blk_write_time,wal_bytes
        from public.pg_stat_statements
        where dbid=(select oid from pg_database where datname=current_database())
          and userid=(select oid from pg_roles where rolname=current_user) and toplevel
        """;
    static final String SAMPLE="""
        select coalesce(query_id::text,'unknown'),coalesce(wait_event_type||'.'||wait_event,'activeNoWait')
        from pg_stat_activity where datname=current_database() and backend_type='client backend'
        and pid<>pg_backend_pid() and state='active'
        """;
    static final Set<String> WORDS=Set.of(("select from where join left inner outer cross lateral on exists "+
            "insert into values update returning delete set conflict distinct order by desc asc limit offset group "+
            "with union all except having case when then else end and or not null is true false count sum max min "+
            "like ilike escape jsonb_extract_path_text cast as text bigint integer uuid begin commit rollback "+
            "for share quota_bytes key no skip locked lock table in exclusive fetch first rows only recursive over partition "+
            "unnest any position lower coalesce row_number floor extract epoch truncate do nothing current_timestamp "+
            "repo path id sha256 name status revision enabled actor action created modified size maven settings "+
            "artifacts repos deleted_repos events accounts tokens groups webhooks webhook_events usage_edges "+
            "orphan_observations integrity_history integrity_report monitor_samples maintenance_runs backup_jobs "+
            "retrievals retrieval_steps builds build_items trash_batches trash_files purged_paths release_proofs "+
            "storage_policy repo_groups monitor_alerts monitor_policy oidc_logins permissions").split(" "));
    static final Pattern TOKENS=Pattern.compile("[a-z_][a-z_0-9$]*|\\$?\\d+(?:\\.\\d+)?|@>|->>|<>|>=|<=|[(),*=+><./-]|\\S");
    static String shape(String sql){
        if(sql==null)return "unknown";
        String s=sql.toLowerCase(Locale.ROOT);
        // Reject nontrivial quoting and comments. Only fixed tokens survive.
        if(s.contains("/*")||s.contains("--")||s.contains("\\")||s.matches("(?s).*\\$[a-z_0-9]*\\$.*"))
            return "other";
        s=s.replaceAll("'(?:[^']|'')*'|\"(?:[^\"]|\"\")*\"","?");
        if(s.contains("'")||s.contains("\""))return "other";
        var m=TOKENS.matcher(s);
        StringJoiner out=new StringJoiner(" ");
        while(m.find()&&out.length()<1200){
            var t=m.group();
            out.add(WORDS.contains(t)||t.matches("@>|->>|<>|>=|<=|[(),*=+><./-]")?t:"?");
        }
        return out.toString().replaceAll("(?:\\? \\. )?\\?(?: , (?:\\? \\. )?\\?){3,}","?list")
                .replace("? . ","");
    }
    record Row(String shape,Timestamp since,double[] values){}
    record Snapshot(String reset,long evictions,Map<String,Row> rows){}
    static Snapshot snapshot(Statement st)throws SQLException{
        var rows=new HashMap<String,Row>();
        try(var r=st.executeQuery(STATS)){
            while(r.next()){
                double[] values=new double[NAMES.length];
                for(int i=0;i<values.length;i++)values[i]=r.getDouble(i+4);
                rows.put(r.getString(1),new Row(shape(r.getString(2)),r.getTimestamp(3),values));
            }
        }
        try(var r=st.executeQuery("select stats_reset::text,dealloc from public.pg_stat_statements_info")){
            r.next();
            return new Snapshot(r.getString(1),r.getLong(2),rows);
        }
    }
    static Map<String,Object> delta(Snapshot a,Snapshot b){
        if(!Objects.equals(a.reset,b.reset)||a.evictions!=b.evictions||!b.rows.keySet().containsAll(a.rows.keySet()))
            throw new IllegalStateException("PostgreSQL counters reset or evicted");
        var result=new ArrayList<Map<String,Object>>();
        var total=new LinkedHashMap<String,Object>();
        for(var name:NAMES)total.put(name,0d);
        b.rows.forEach((id,row)->{
            var prev=a.rows.get(id);
            if(prev!=null&&!row.since.equals(prev.since))throw new IllegalStateException("statement reset");
            var item=new LinkedHashMap<String,Object>();
            item.put("id",id);
            item.put("shape",row.shape);
            boolean changed=false;
            for(int i=0;i<NAMES.length;i++){
                double d=row.values[i]-(prev==null?0:prev.values[i]);
                if(d<0||!Double.isFinite(d))throw new IllegalStateException("invalid counter delta");
                changed|=d!=0;
                item.put(NAMES[i],d);
                total.put(NAMES[i],(double)total.get(NAMES[i])+d);
            }
            if(changed)result.add(item);
        });
        result.sort(Comparator.comparingDouble(m->-((double)m.get("execMs")+(double)m.get("planMs"))));
        var out=new LinkedHashMap<String,Object>();
        out.put("totals",total);
        out.put("queries",result);
        return out;
    }
    static String json(Object x){
        if(x instanceof Number)return x.toString();
        if(x instanceof String s)return "\""+s.replace("\\","\\\\").replace("\"","\\\"")+"\"";
        if(x instanceof Map<?,?> m){
            var j=new StringJoiner(",", "{","}");
            m.forEach((k,v)->j.add(json(k)+":"+json(v)));
            return j.toString();
        }
        if(x instanceof List<?> l){
            var j=new StringJoiner(",\n","[","]");
            l.forEach(v->j.add(json(v)));
            return j.toString();
        }
        throw new IllegalArgumentException();
    }
    static void run(Path data,int port,Path output)throws Exception{
        var tmp=Path.of(System.getProperty("java.io.tmpdir")).toRealPath();
        if(!data.getParent().getParent().equals(tmp) ||
                !data.getParent().getFileName().toString().startsWith("jarbor-step18-"))
            throw new IllegalArgumentException("Expected disposable step18 data");
        Path cluster=data.resolve("postgres"),secret=data.resolve("postgres.secret");
        if(!Files.isRegularFile(secret,LinkOption.NOFOLLOW_LINKS)||!cluster.toRealPath().equals(cluster)
                ||!Files.readString(cluster.resolve("PG_VERSION")).strip().equals("17"))throw new IllegalStateException();
        var ready=Path.of(output+".ready");
        var stop=Path.of(output+".stop");
        if(Files.exists(output)||Files.exists(ready)||Files.exists(stop))throw new IllegalArgumentException("Use fresh output");
        try(var c=DriverManager.getConnection("jdbc:postgresql://127.0.0.1:"+port+"/postgres?connectTimeout=5&socketTimeout=15",
                "depot",Files.readString(secret).strip());var st=c.createStatement()){
            try(var r=st.executeQuery("show data_directory")){
                if(!r.next()||!Files.isSameFile(cluster,Path.of(r.getString(1))))throw new IllegalStateException("Cluster mismatch");
            }
            st.execute("set pg_stat_statements.track='none'");
            st.execute("create extension if not exists pg_stat_statements with schema public");
            try(var r=st.executeQuery("select current_setting('pg_stat_statements.track_planning'),current_setting('track_io_timing')")){
                if(!r.next()||!"on".equals(r.getString(1))||!"on".equals(r.getString(2)))
                    throw new IllegalStateException("Missing planning or I/O timers");
            }
            var waits=new TreeMap<String,Map<String,Integer>>();
            var events=new TreeMap<String,Integer>();
            int polls=0;
            var before=snapshot(st);
            long start=System.nanoTime();
            Files.createFile(ready);
            while(!Files.exists(stop)){
                if(System.nanoTime()-start>3_600_000_000_000L)throw new IllegalStateException("Missing stop marker");
                try(var r=st.executeQuery(SAMPLE)){
                    polls++;
                    while(r.next()){
                        var event=r.getString(2);
                        if(!event.matches("[A-Za-z0-9_.]+"))event="other";
                        events.merge(event,1,Integer::sum);
                        waits.computeIfAbsent(r.getString(1),k->new TreeMap<>()).merge(event,1,Integer::sum);
                    }
                }
                Thread.sleep(25);
            }
            long end=System.nanoTime();
            var out=delta(before,snapshot(st));
            out.put("elapsedMs",(end-start)/1e6);
            out.put("polls",polls);
            out.put("activeBackendSamples",events);
            out.put("samplesByQuery",waits);
            Files.writeString(output,json(out)+"\n",StandardOpenOption.CREATE_NEW);
        }
    }
    public static void main(String[] args)throws Exception{
        if(args.length==1&&args[0].equals("--self-test")){
            var s=shape("select a1.path from artifacts a1 where a1.repo='sensitive' and a1.id=$1");
            if(s.contains("sensitive")||s.contains("a1")||!s.contains("artifacts"))throw new AssertionError();
            var v=new double[NAMES.length];
            v[0]=10;
            var a=new Snapshot("a",0,Map.of("123",new Row(s,new Timestamp(0),v.clone())));
            v[0]+=2;
            var b=new Snapshot("a",0,Map.of("123",new Row(s,new Timestamp(0),v)));
            if(!json(delta(a,b)).contains("\"calls\":2.0"))throw new AssertionError();
            System.out.println(json(delta(a,b)));
            return;
        }
        try{run(Path.of(args[0]).toRealPath(),Integer.parseInt(args[1]),Path.of(args[2]));}
        catch(SQLException e){throw new IllegalStateException("Profiler JDBC failed, SQLSTATE "+e.getSQLState());}
    }
}
