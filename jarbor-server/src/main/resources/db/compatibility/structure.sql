-- Structural contract of the unversioned Jarbor 3.9 schema. Ignore object IDs,
-- column order, sequence counters and optional concurrent search accelerators.
with relations as (
    select oid, relname, relkind, relpersistence, relrowsecurity from pg_catalog.pg_class
    where relnamespace = current_schema()::regnamespace
      and relkind in ('r','p','v','m','S','f')
      and relname <> 'flyway_schema_history'
)
select concat_ws('|','relation',relname,relkind,relpersistence,relrowsecurity)
from relations
union all
select concat_ws('|','column',r.relname,a.attname,format_type(a.atttypid,a.atttypmod),
                 a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid))
from relations r join pg_attribute a on a.attrelid=r.oid
left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
where a.attnum>0 and not a.attisdropped and r.relkind<>'S'
union all
select concat_ws('|','constraint',r.relname,c.conname,c.convalidated,pg_get_constraintdef(c.oid))
from relations r join pg_constraint c on c.conrelid=r.oid
where c.contype<>'n'
union all
select concat_ws('|','index',r.relname,c.relname,i.indisvalid,i.indisready,
                 replace(pg_get_indexdef(c.oid),' ON '||quote_ident(current_schema())||'.',' ON '))
from relations r join pg_index i on i.indrelid=r.oid join pg_class c on c.oid=i.indexrelid
where not (not i.indisunique and r.relname='artifacts' and c.relname in
    ('jarbor_artifact_exact','jarbor_artifact_fragment','jarbor_group_fragment','jarbor_path_fragment'))
union all
select concat_ws('|','sequence',r.relname,s.seqtypid::regtype,s.seqincrement,s.seqmin,s.seqmax,s.seqcycle)
from relations r join pg_sequence s on s.seqrelid=r.oid
union all
select concat_ws('|','trigger',r.relname,t.tgenabled,pg_get_triggerdef(t.oid,true))
from relations r join pg_trigger t on t.tgrelid=r.oid where not t.tgisinternal
union all
select concat_ws('|','function',p.proname,pg_get_function_identity_arguments(p.oid),
                 l.lanname,p.prosecdef,regexp_replace(trim(p.prosrc),'[[:space:]]+',' ','g'))
from pg_proc p join pg_language l on l.oid=p.prolang
where p.pronamespace=current_schema()::regnamespace and p.proname='depot_track_object'
