-- Installation-specific state and derived data. Run after a logical restore.
-- Only temporary login references. No OIDC tokens or provider secrets.
create unlogged table oidc_logins(
 principal text primary key, revision uuid not null unique, expires timestamptz not null, groups_csv text not null
);

-- History for tasks without an existing durable report. Keep it local to this installation.
create table maintenance_runs(
 id uuid primary key default gen_random_uuid(), task text not null, action text not null,
 scheduled boolean not null, started timestamptz not null default now(), finished timestamptz,
 status text not null, summary text not null
);
create index maintenance_recent on maintenance_runs(started desc,id);
create index trash_hash on trash_files(sha256);
-- Instance-local report, intentionally excluded from backup/restore.
create table integrity_report(
 singleton boolean primary key default true check(singleton), report jsonb not null
);
alter table integrity_report add column scheduled boolean not null default false;
-- Local operational state. Retention of history must not clear unresolved incidents.
create table integrity_plan(
 singleton boolean primary key default true check(singleton),
 revision uuid not null default gen_random_uuid(), daily text not null default '03:00',
 weekday int not null default 0 check(weekday between 0 and 7), next_run timestamptz,
 damage boolean not null default false, failed boolean not null default false
);
insert into integrity_plan default values;
create table integrity_history(
 position bigint generated always as identity primary key,
 id uuid not null unique, scheduled boolean not null, report jsonb not null
);

-- A shared blob can outlive any one path. Track reference changes in the same
-- transaction as publication, replacement, trash and restore (including COPY).
create table orphan_observations(
 sha256 text primary key, observed_at timestamptz not null default clock_timestamp()
);
create function depot_track_object() returns trigger language plpgsql as '
begin
 if TG_OP = ''UPDATE'' and old.sha256 = new.sha256 then return null; end if;
 if TG_OP <> ''DELETE'' then
   delete from orphan_observations where sha256=new.sha256;
 end if;
 if TG_OP <> ''INSERT'' and not exists(select 1 from artifacts where sha256=old.sha256)
                       and not exists(select 1 from trash_files where sha256=old.sha256) then
   insert into orphan_observations(sha256,observed_at) values(old.sha256,clock_timestamp())
   on conflict(sha256) do update set observed_at=clock_timestamp();
 end if;
 return null;
end;';
create trigger depot_artifact_reference after insert or update of sha256 or delete
 on artifacts for each row execute function depot_track_object();
create trigger depot_trash_reference after insert or update of sha256 or delete
 on trash_files for each row execute function depot_track_object();

-- This instance's operations and timers stay outside a restored snapshot.
create table backup_policy(
 singleton boolean primary key default true check(singleton),
 daily text not null default '02:00', next_run timestamptz,
 revision uuid not null default gen_random_uuid()
);
insert into backup_policy default values;
create table backup_jobs(
 id uuid primary key, action text not null, backup_id uuid not null, scheduled boolean not null,
 started timestamptz not null default now(), finished timestamptz,
 status text not null default 'running', message text not null default '', target text not null default ''
);
create index backup_recent on backup_jobs(started desc);
create table backup_files(
 id uuid primary key, created timestamptz not null, scheduled boolean not null,
 bytes bigint not null, objects bigint not null, files bigint not null, sha256 text not null,
 verified timestamptz, valid boolean
);

-- Observations and limits belong to this installation, not to the restored package.
create table monitor_policy(
 singleton boolean primary key default true check(singleton),
 revision uuid not null default gen_random_uuid(),
 heap_percent int not null default 90 check(heap_percent between 1 and 100),
 disk_percent int not null default 90 check(disk_percent between 1 and 100),
 quota_percent int not null default 90 check(quota_percent between 1 and 100),
 failures int not null default 3 check(failures between 1 and 10000),
 backup_hours int not null default 0 check(backup_hours between 0 and 8760)
);
insert into monitor_policy default values;
alter table monitor_policy add column cpu_percent int not null default 0 check(cpu_percent between 0 and 100);
alter table monitor_policy add column database_ms int not null default 0 check(database_ms between 0 and 60000);
alter table monitor_policy add column requests_5m int not null default 0 check(requests_5m between 0 and 1000000000);
create table monitor_samples(
 measured timestamptz primary key, cpu_percent double precision, heap_percent double precision,
 disk_percent double precision, database_ms double precision,
 requests_5m bigint not null, errors_5xx_5m bigint not null, alerts int not null
);
create table monitor_alerts(
 id uuid primary key default gen_random_uuid(), code text not null, source text not null,
 repo text not null, severity text not null, message text not null,
 opened timestamptz not null default now(), acknowledged timestamptz,
 acknowledged_by text not null default '', resolved timestamptz
);
create unique index monitor_active on monitor_alerts(code,source) where resolved is null;
create index monitor_history on monitor_alerts(resolved desc);

-- Derived from the physical path. NULL means not yet indexed after an upgrade or restore.
alter table artifacts add column maven jsonb;
create index artifacts_maven on artifacts using gin(maven jsonb_path_ops);
create index artifacts_by_path on artifacts(path);
create index artifacts_not_indexed on artifacts(repo,path) where maven is null;

-- Derived, disposable index of direct Maven declarations. Null state means pending.
alter table artifacts add column usage_state text;
alter table artifacts add column usage_edges jsonb;
-- 2.3 edges lack optional and exclusions. Rebuild in batches while keeping direct lookups available.
alter table artifacts add column usage_format smallint;
create index pom_queue_v2 on artifacts(repo,path)
 where (usage_state is null or usage_format is null) and maven @> '{"extension":"pom","classifier":""}';
create index pom_coverage_v2 on artifacts(repo,path) include(usage_state,usage_format)
 where maven @> '{"extension":"pom","classifier":""}';
create index pom_dependencies on artifacts using gin(usage_edges jsonb_path_ops)
 where usage_edges is not null;

-- Operational diagnostics survive restarts, not application archive restores.
-- Repositories are snapshots, never foreign keys to the current inventory.
create table retrievals (
 id bigserial primary key, request_id uuid not null unique, time timestamptz not null,
 actor text not null, identity_kind text not null, method text not null, repo text not null,
 virtual boolean not null, path text not null, checksum text not null, status integer not null,
 duration_ms bigint not null, source text not null, outcome text not null, rule text not null,
 sha256 text not null, stale boolean not null, sources jsonb not null, steps jsonb not null
);
create index retrievals_by_time on retrievals(time);
create index retrievals_by_repo on retrievals(repo,id desc);
create index retrievals_by_path on retrievals(path,id desc);
create index retrievals_by_source on retrievals using gin(sources jsonb_path_ops);

create table pom_worker (
 singleton boolean primary key default true check(singleton), paused boolean not null default false
);
insert into pom_worker(singleton) values(true);
