create table if not exists accounts(
 username text primary key, role text not null,
 password_hash text not null, revision uuid not null unique
);
create unique index if not exists accounts_name on accounts(lower(username));

-- Only temporary login references. No OIDC tokens or provider secrets.
create unlogged table if not exists oidc_logins(
 principal text primary key, revision uuid not null unique, expires timestamptz not null, groups_csv text not null
);
create table if not exists release_checks(
 sha256 text not null, generation bigint not null, revision uuid not null unique,
 report text, block_reason text not null, actor text not null, recorded timestamptz not null default now(),
 primary key(sha256,generation)
);
create table if not exists release_proofs(
 build_id uuid not null, target_instance uuid not null, sha256 text not null, revision uuid not null references release_checks(revision),
 actor text not null, created timestamptz not null default now(), policy text not null
);
create table if not exists repos(
 key text primary key, type text not null, policy text not null, url text not null default '',
 members text not null default '', offline boolean not null default false
);
alter table repos add column if not exists enabled boolean not null default true;
alter table repos add column if not exists revision bigint not null default 1;
alter table repos add column if not exists settings jsonb not null default '{}';
alter table repos add column if not exists credential text not null default '';
alter table repos add column if not exists instance_id uuid not null default gen_random_uuid();

create table if not exists webhooks(
 id uuid primary key, name text not null, repo text not null references repos(key),
 url text not null, certificate text not null, credential text not null, enabled boolean not null default true,
 unique(repo,url)
);
create table if not exists webhook_events(
 id uuid primary key, hook uuid not null references webhooks(id) on delete cascade,
 kind text not null, path text not null, created timestamptz not null, payload text not null,
 state text not null default 'pending', attempts integer not null default 0,
 due timestamptz default now(), lease uuid, status integer, error text not null default ''
);
create index if not exists webhook_history on webhook_events(hook,created desc,id desc);
create index if not exists webhook_queue on webhook_events(hook,due,created,id) where due is not null;
create index if not exists webhook_retention on webhook_events(created);

create table if not exists depot_setup(step text primary key);
with seed as (
  insert into depot_setup(step) values('repositories') on conflict do nothing returning step
)
insert into repos(key,type,policy,url,members)
select initial.* from seed cross join (values
 ('libs-release-local','local','release','',''),
 ('libs-snapshot-local','local','snapshot','',''),
 ('central-proxy','remote','mixed','https://repo.maven.apache.org/maven2/',''),
 ('maven-public','virtual','mixed','','libs-release-local,libs-snapshot-local,central-proxy')
 ) as initial(key,type,policy,url,members) where not exists (select 1 from repos)
on conflict do nothing;

create table if not exists artifacts(
 repo text references repos(key), path text not null, size bigint not null,
 sha256 text not null, sha1 text not null, md5 text not null, sha512 text not null,
 created timestamptz not null default now(), primary key(repo,path)
);
create index if not exists artifact_recent on artifacts(created desc);
create index if not exists artifact_hash on artifacts(sha256);
create index if not exists artifact_sha1 on artifacts(sha1);
create index if not exists artifact_md5 on artifacts(md5);
create table if not exists tokens (
 id uuid primary key, name text not null, role text not null,
 repo text not null, prefix text not null, digest text unique not null, expires timestamptz not null
);
create table if not exists events (
 id bigserial primary key, time timestamptz not null default now(),
 actor text not null, action text not null, repo text not null, path text not null
);

-- Preserve checksums of the submitted XML when concurrent deploys require merging.
alter table artifacts add column if not exists submitted_hashes jsonb not null default '[]';
create table if not exists deleted_repos(key text primary key, revision bigint not null);

-- Permission subjects reference live identities. Deleting and recreating a name never recovers grants.
alter table accounts drop constraint if exists accounts_role_check,
    add constraint accounts_role_check check(role in ('admin','deploy','read','scoped'));
alter table tokens add column if not exists owner text references accounts(username) on delete cascade;
create index if not exists token_owner on tokens(owner);
create sequence if not exists group_revision;
create table if not exists user_groups(
 name text primary key, description text not null, revision bigint not null default nextval('group_revision')
);
create unique index if not exists group_name on user_groups(lower(name));
create table if not exists memberships(
 group_name text references user_groups(name) on delete cascade,
 username text references accounts(username) on delete cascade,
 primary key(group_name,username)
);
create index if not exists membership_user on memberships(username);
create table if not exists permissions(
 id uuid primary key default gen_random_uuid(),
 username text references accounts(username) on delete cascade,
 group_name text references user_groups(name) on delete cascade,
 repo text not null references repos(key) on delete cascade,
 prefix text not null, level text not null check(level in ('read','deploy','overwrite')),
 check(num_nonnulls(username,group_name)=1)
);
alter table permissions drop constraint if exists permissions_level_check,
 add constraint permissions_level_check check(level in ('read','deploy','overwrite','remove'));
-- Deletion is an independent grant and never raises a publication level.
create unique index if not exists user_rule_level on permissions(username,repo,prefix,(level='remove'));
create unique index if not exists group_rule_level on permissions(group_name,repo,prefix,(level='remove'));
drop index if exists user_rule;
drop index if exists group_rule;
create index if not exists rule_repo on permissions(repo);

create table if not exists trash_batches(
 id uuid primary key, repo text not null references repos(key), path text not null,
 actor text not null, deleted timestamptz not null default now(), action text not null,
 whole boolean not null, indexed boolean not null
);
create index if not exists trash_recent on trash_batches(deleted desc);
create index if not exists trash_repository on trash_batches(repo);
create table if not exists trash_files(
 batch uuid references trash_batches(id) on delete cascade, path text not null,
 size bigint not null, sha256 text not null, sha1 text not null, md5 text not null,
 sha512 text not null, created timestamptz not null, primary key(batch,path)
);
create index if not exists trash_path on trash_files(path);
create index if not exists artifact_history on events(repo,path,id desc);
create index if not exists event_repo_deleted on events(repo,id desc) where action='DELETE_REPO';
create index if not exists event_repo_history on events(repo,id desc);

alter table repos add column if not exists quota_bytes bigint not null default 0 check(quota_bytes>=0);
alter table repos add column if not exists quota_revision uuid not null default gen_random_uuid();
create table if not exists storage_policy(
 singleton boolean primary key default true check(singleton),
 days int not null default 0 check(days between 0 and 3650),
 revision uuid not null default gen_random_uuid(),
 store_id uuid not null default gen_random_uuid(), bound boolean not null default false,
 last_run timestamptz, last_result text not null default ''
);
alter table storage_policy add column if not exists last_failed boolean not null default false;
alter table storage_policy add column if not exists orphan_days int not null default 7 check(orphan_days between 1 and 3650);
alter table storage_policy add column if not exists cleanup_frequency text not null default 'hourly'
    check(cleanup_frequency in ('hourly','daily','weekly'));
alter table storage_policy add column if not exists cleanup_time text not null default '04:00';
alter table storage_policy add column if not exists cleanup_weekday int not null default 0 check(cleanup_weekday between 0 and 7);
alter table storage_policy add column if not exists cleanup_next timestamptz;
insert into storage_policy default values on conflict do nothing;
-- History for tasks without an existing durable report. Keep it local to this installation.
create table if not exists maintenance_runs(
 id uuid primary key default gen_random_uuid(), task text not null, action text not null,
 scheduled boolean not null, started timestamptz not null default now(), finished timestamptz,
 status text not null, summary text not null
);
create index if not exists maintenance_recent on maintenance_runs(started desc,id);
create index if not exists trash_hash on trash_files(sha256);
-- Instance-local report, intentionally excluded from backup/restore.
create table if not exists integrity_report(
 singleton boolean primary key default true check(singleton), report jsonb not null
);
alter table integrity_report add column if not exists scheduled boolean not null default false;
-- Local operational state. Retention of history must not clear unresolved incidents.
create table if not exists integrity_plan(
 singleton boolean primary key default true check(singleton),
 revision uuid not null default gen_random_uuid(), daily text not null default '03:00',
 weekday int not null default 0 check(weekday between 0 and 7), next_run timestamptz,
 damage boolean not null default false, failed boolean not null default false
);
insert into integrity_plan default values on conflict do nothing;
create table if not exists integrity_history(
 position bigint generated always as identity primary key,
 id uuid not null unique, scheduled boolean not null, report jsonb not null
);

-- A shared blob can outlive any one path. Track reference changes in the same
-- transaction as publication, replacement, trash and restore (including COPY).
create table if not exists orphan_observations(
 sha256 text primary key, observed_at timestamptz not null default clock_timestamp()
);
create or replace function depot_track_object() returns trigger language plpgsql as '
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
create or replace trigger depot_artifact_reference after insert or update of sha256 or delete
 on artifacts for each row execute function depot_track_object();
create or replace trigger depot_trash_reference after insert or update of sha256 or delete
 on trash_files for each row execute function depot_track_object();
-- Preserve release immutability and reject stale version lists even after the bytes have gone.
create table if not exists purged_paths(
 repo text references repos(key) on delete cascade, path text not null,
 release_hash text, primary key(repo,path)
);

-- This instance's operations and timers stay outside a restored snapshot.
create table if not exists backup_policy(
 singleton boolean primary key default true check(singleton),
 daily text not null default '02:00', next_run timestamptz,
 revision uuid not null default gen_random_uuid()
);
insert into backup_policy default values on conflict do nothing;
create table if not exists backup_jobs(
 id uuid primary key, action text not null, backup_id uuid not null, scheduled boolean not null,
 started timestamptz not null default now(), finished timestamptz,
 status text not null default 'running', message text not null default '', target text not null default ''
);
create index if not exists backup_recent on backup_jobs(started desc);
create table if not exists backup_files(
 id uuid primary key, created timestamptz not null, scheduled boolean not null,
 bytes bigint not null, objects bigint not null, files bigint not null, sha256 text not null,
 verified timestamptz, valid boolean
);

-- Observations and limits belong to this installation, not to the restored package.
create table if not exists monitor_policy(
 singleton boolean primary key default true check(singleton),
 revision uuid not null default gen_random_uuid(),
 heap_percent int not null default 90 check(heap_percent between 1 and 100),
 disk_percent int not null default 90 check(disk_percent between 1 and 100),
 quota_percent int not null default 90 check(quota_percent between 1 and 100),
 failures int not null default 3 check(failures between 1 and 10000),
 backup_hours int not null default 0 check(backup_hours between 0 and 8760)
);
insert into monitor_policy default values on conflict do nothing;
alter table monitor_policy add column if not exists cpu_percent int not null default 0 check(cpu_percent between 0 and 100);
alter table monitor_policy add column if not exists database_ms int not null default 0 check(database_ms between 0 and 60000);
alter table monitor_policy add column if not exists requests_5m int not null default 0 check(requests_5m between 0 and 1000000000);
create table if not exists monitor_samples(
 measured timestamptz primary key, cpu_percent double precision, heap_percent double precision,
 disk_percent double precision, database_ms double precision,
 requests_5m bigint not null, errors_5xx_5m bigint not null, alerts int not null
);
create table if not exists monitor_alerts(
 id uuid primary key default gen_random_uuid(), code text not null, source text not null,
 repo text not null, severity text not null, message text not null,
 opened timestamptz not null default now(), acknowledged timestamptz,
 acknowledged_by text not null default '', resolved timestamptz
);
create unique index if not exists monitor_active on monitor_alerts(code,source) where resolved is null;
create index if not exists monitor_history on monitor_alerts(resolved desc);

-- Build history records identities, never a retention reference to a blob.
create table if not exists builds(
 id uuid primary key default gen_random_uuid(), name text not null, number text not null,
 created timestamptz not null default now(), actor text not null, unique(name,number)
);
create index if not exists builds_recent on builds(created desc,id);
create table if not exists build_files(
 build_id uuid not null references builds(id), position int not null, dependency boolean not null,
 module text not null, repo text not null, instance_id uuid not null, path text not null,
 sha256 text not null, size bigint not null check(size>=0), primary key(build_id,position)
);
create unique index if not exists build_output on build_files(build_id,path) where not dependency;
create unique index if not exists build_input on build_files(build_id,module,repo,path) where dependency;
create index if not exists build_hash on build_files(sha256);
create table if not exists build_promotions(
 id uuid primary key default gen_random_uuid(), build_id uuid not null references builds(id),
 target text not null, instance_id uuid not null, actor text not null,
 created timestamptz not null default now(), files int not null check(files>0), bytes bigint not null check(bytes>=0)
);
create index if not exists promoted_build on build_promotions(build_id,created desc);

-- Annotations belong to a logical file, never to the shared object.
alter table artifacts add column if not exists properties jsonb not null default '{}';
alter table artifacts add column if not exists property_revision uuid not null default gen_random_uuid();
alter table trash_files add column if not exists properties jsonb not null default '{}';
alter table trash_files add column if not exists property_revision uuid not null default gen_random_uuid();
create index if not exists artifact_properties on artifacts using gin(properties);

-- Derived from the physical path. NULL means not yet indexed after an upgrade or restore.
alter table artifacts add column if not exists maven jsonb;
create index if not exists artifacts_maven on artifacts using gin(maven jsonb_path_ops);
create index if not exists artifacts_by_path on artifacts(path);
create index if not exists artifacts_not_indexed on artifacts(repo,path) where maven is null;

-- Derived, disposable index of direct Maven declarations. Null state means pending.
alter table artifacts add column if not exists usage_state text;
alter table artifacts add column if not exists usage_edges jsonb;
-- 2.3 edges lack optional and exclusions. Rebuild in batches while keeping direct lookups available.
alter table artifacts add column if not exists usage_format smallint;
drop index if exists pom_queue;
drop index if exists pom_coverage;
create index if not exists pom_queue_v2 on artifacts(repo,path)
 where (usage_state is null or usage_format is null) and maven @> '{"extension":"pom","classifier":""}';
create index if not exists pom_coverage_v2 on artifacts(repo,path) include(usage_state,usage_format)
 where maven @> '{"extension":"pom","classifier":""}';
create index if not exists pom_dependencies on artifacts using gin(usage_edges jsonb_path_ops)
 where usage_edges is not null;

-- Operational diagnostics survive restarts, not application archive restores.
-- Repositories are snapshots, never foreign keys to the current inventory.
create table if not exists retrievals (
 id bigserial primary key, request_id uuid not null unique, time timestamptz not null,
 actor text not null, identity_kind text not null, method text not null, repo text not null,
 virtual boolean not null, path text not null, checksum text not null, status integer not null,
 duration_ms bigint not null, source text not null, outcome text not null, rule text not null,
 sha256 text not null, stale boolean not null, sources jsonb not null, steps jsonb not null
);
create index if not exists retrievals_by_time on retrievals(time);
create index if not exists retrievals_by_repo on retrievals(repo,id desc);
create index if not exists retrievals_by_path on retrievals(path,id desc);
create index if not exists retrievals_by_source on retrievals using gin(sources jsonb_path_ops);

create table if not exists pom_worker (
 singleton boolean primary key default true check(singleton), paused boolean not null default false
);
insert into pom_worker(singleton) values(true) on conflict do nothing;

