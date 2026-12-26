package dev.depot;

import java.nio.file.*;
import java.sql.DriverManager;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.server.ResponseStatusException;

/** Run only on an isolated local package. Use a private temporary table and roll back every change. */
public class RetrievalRetention {
    public static void main(String[] args) throws Exception {
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE")))throw new IllegalStateException("QA fixture required");
        Path data=Path.of(System.getenv("DEPOT_DATA")).toRealPath();
        try(var con=DriverManager.getConnection("jdbc:postgresql://127.0.0.1:55438/postgres","depot",
                Files.readString(data.resolve("postgres.secret")).strip())){
            con.setAutoCommit(false);
            try{
                var db=new JdbcTemplate(new SingleConnectionDataSource(con,true));
                if(!data.resolve("postgres").toRealPath().equals(Path.of(db.queryForObject("show data_directory",String.class)).toRealPath()))
                    throw new IllegalStateException("Wrong QA cluster");
                db.execute("set local search_path=pg_temp");
                db.execute("create temp table retrievals (like public.retrievals including indexes) on commit drop");
                db.execute("create temp sequence qa_retrieval_ids start with 100001");
                db.execute("alter table pg_temp.retrievals alter column id set default nextval('pg_temp.qa_retrieval_ids')");
                db.execute("""
                    insert into pg_temp.retrievals(id,request_id,time,actor,identity_kind,method,repo,virtual,path,
                      checksum,status,duration_ms,source,outcome,rule,sha256,stale,sources,steps)
                    select n,gen_random_uuid(),now(),'qa','account','GET','test',false,'test.jar','',
                      404,1,'','MISS','DIRECT','',false,'[]','[]' from generate_series(1,100000) n
                    """);
                var history=new Retrievals(db);
                var user=new Access.User("qa","admin","","",new Rights("admin",List.of()),null,null);
                UUID id=UUID.randomUUID();
                history.record(new Resolution(user,"GET","test","test.jar",""),id.toString(),404);
                if(db.queryForObject("select count(*) from pg_temp.retrievals",Integer.class)!=100000 ||
                   db.queryForObject("select min(id) from pg_temp.retrievals",Long.class)!=2L)
                    throw new AssertionError("Entry limit");
                var params=new LinkedMultiValueMap<String,String>();
                params.set("requestId",id.toString());
                db.update("update pg_temp.retrievals set time=now()-interval '30 days' where request_id=?",id);
                if(history.list(user,params).items().size()!=1)throw new AssertionError("Exact age limit");
                db.update("update pg_temp.retrievals set time=time-interval '1 second' where request_id=?",id);
                if(!history.list(user,params).items().isEmpty())throw new AssertionError("Expired item visible");
                try{
                    history.export(user,id.toString());
                    throw new AssertionError("Expired item downloadable");
                }catch(ResponseStatusException e){if(e.getStatusCode().value()!=404)throw e;}
                history.expire();
                if(db.queryForObject("select count(*) from pg_temp.retrievals",Integer.class)!=99999)
                    throw new AssertionError("Expiry");
                System.out.println("Retention OK: 100001 / 100000, 30 days and 30 days + 1 second, list, export and cleanup");
            }finally{con.rollback();}
        }
    }
}
