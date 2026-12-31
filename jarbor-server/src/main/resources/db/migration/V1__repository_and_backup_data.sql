-- Import target for the explicit COPY projections of Jarbor backup formats 1-6.
create table accounts(
 username text primary key, role text not null,
 password_hash text not null, revision uuid not null unique
);
create unique index accounts_name on accounts(lower(username));

create table repos(
 key text primary key, type text not null, policy text not null, url text not null default '',
 members text not null default '', offline boolean not null default false
);
alter table repos add column enabled boolean not null default true;
alter table repos add column revision bigint not null default 1;
alter table repos add column settings jsonb not null default '{}';
alter table repos add column credential text not null default '';
alter table repos add column instance_id uuid not null default gen_random_uuid();

create table depot_setup(step text primary key);
insert into depot_setup(step) values('repositories');
insert into repos(key,type,policy,url,members) values
 ('libs-release-local','local','release','',''),
 ('libs-snapshot-local','local','snapshot','',''),
 ('central-proxy','remote','mixed','https://repo.maven.apache.org/maven2/',''),
 ('maven-public','virtual','mixed','','libs-release-local,libs-snapshot-local,central-proxy');

create table artifacts(
 repo text references repos(key), path text not null, size bigint not null,
 sha256 text not null, sha1 text not null, md5 text not null, sha512 text not null,
 created timestamptz not null default now(), primary key(repo,path)
);
create index artifact_recent on artifacts(created desc);
create index artifact_hash on artifacts(sha256);
create index artifact_sha1 on artifacts(sha1);
create index artifact_md5 on artifacts(md5);
create table tokens (
 id uuid primary key, name text not null, role text not null,
 repo text not null, prefix text not null, digest text unique not null, expires timestamptz not null
);
create table events (
 id bigserial primary key, time timestamptz not null default now(),
 actor text not null, action text not null, repo text not null, path text not null
);

-- Preserve checksums of the submitted XML when concurrent deploys require merging.
alter table artifacts add column submitted_hashes jsonb not null default '[]';
create table deleted_repos(key text primary key, revision bigint not null);

-- Permission subjects reference live identities. Deleting and recreating a name never recovers grants.
alter table accounts add constraint accounts_role_check check(role in ('admin','deploy','read','scoped'));
alter table tokens add column owner text references accounts(username) on delete cascade;
create index token_owner on tokens(owner);
create sequence group_revision;
create table user_groups(
 name text primary key, description text not null, revision bigint not null default nextval('group_revision')
);
create unique index group_name on user_groups(lower(name));
create table memberships(
 group_name text references user_groups(name) on delete cascade,
 username text references accounts(username) on delete cascade,
 primary key(group_name,username)
);
create index membership_user on memberships(username);
create table permissions(
 id uuid primary key default gen_random_uuid(),
 username text references accounts(username) on delete cascade,
 group_name text references user_groups(name) on delete cascade,
 repo text not null references repos(key) on delete cascade,
 prefix text not null, level text not null check(level in ('read','deploy','overwrite','remove')),
 check(num_nonnulls(username,group_name)=1)
);
-- Deletion is an independent grant and never raises a publication level.
create unique index user_rule_level on permissions(username,repo,prefix,(level='remove'));
create unique index group_rule_level on permissions(group_name,repo,prefix,(level='remove'));
create index rule_repo on permissions(repo);

create table trash_batches(
 id uuid primary key, repo text not null references repos(key), path text not null,
 actor text not null, deleted timestamptz not null default now(), action text not null,
 whole boolean not null, indexed boolean not null
);
create index trash_recent on trash_batches(deleted desc);
create index trash_repository on trash_batches(repo);
create table trash_files(
 batch uuid references trash_batches(id) on delete cascade, path text not null,
 size bigint not null, sha256 text not null, sha1 text not null, md5 text not null,
 sha512 text not null, created timestamptz not null, primary key(batch,path)
);
create index trash_path on trash_files(path);
create index artifact_history on events(repo,path,id desc);
create index event_repo_deleted on events(repo,id desc) where action='DELETE_REPO';
create index event_repo_history on events(repo,id desc);

alter table repos add column quota_bytes bigint not null default 0 check(quota_bytes>=0);
alter table repos add column quota_revision uuid not null default gen_random_uuid();
create table storage_policy(
 singleton boolean primary key default true check(singleton),
 days int not null default 0 check(days between 0 and 3650),
 revision uuid not null default gen_random_uuid(),
 store_id uuid not null default gen_random_uuid(), bound boolean not null default false,
 last_run timestamptz, last_result text not null default ''
);
alter table storage_policy add column last_failed boolean not null default false;
alter table storage_policy add column orphan_days int not null default 7 check(orphan_days between 1 and 3650);
alter table storage_policy add column cleanup_frequency text not null default 'hourly'
    check(cleanup_frequency in ('hourly','daily','weekly'));
alter table storage_policy add column cleanup_time text not null default '04:00';
alter table storage_policy add column cleanup_weekday int not null default 0 check(cleanup_weekday between 0 and 7);
alter table storage_policy add column cleanup_next timestamptz;
insert into storage_policy default values;

-- Preserve release immutability and reject stale version lists even after the bytes have gone.
create table purged_paths(
 repo text references repos(key) on delete cascade, path text not null,
 release_hash text, primary key(repo,path)
);

-- Build history records identities, never a retention reference to a blob.
create table builds(
 id uuid primary key default gen_random_uuid(), name text not null, number text not null,
 created timestamptz not null default now(), actor text not null, unique(name,number)
);
create index builds_recent on builds(created desc,id);
create table build_files(
 build_id uuid not null references builds(id), position int not null, dependency boolean not null,
 module text not null, repo text not null, instance_id uuid not null, path text not null,
 sha256 text not null, size bigint not null check(size>=0), primary key(build_id,position)
);
create unique index build_output on build_files(build_id,path) where not dependency;
create unique index build_input on build_files(build_id,module,repo,path) where dependency;
create index build_hash on build_files(sha256);
create table build_promotions(
 id uuid primary key default gen_random_uuid(), build_id uuid not null references builds(id),
 target text not null, instance_id uuid not null, actor text not null,
 created timestamptz not null default now(), files int not null check(files>0), bytes bigint not null check(bytes>=0)
);
create index promoted_build on build_promotions(build_id,created desc);

-- Annotations belong to a logical file, never to the shared object.
alter table artifacts add column properties jsonb not null default '{}';
alter table artifacts add column property_revision uuid not null default gen_random_uuid();
alter table trash_files add column properties jsonb not null default '{}';
alter table trash_files add column property_revision uuid not null default gen_random_uuid();
create index artifact_properties on artifacts using gin(properties);

create table webhooks(
 id uuid primary key, name text not null, repo text not null references repos(key),
 url text not null, certificate text not null, credential text not null, enabled boolean not null default true,
 unique(repo,url)
);
create table webhook_events(
 id uuid primary key, hook uuid not null references webhooks(id) on delete cascade,
 kind text not null, path text not null, created timestamptz not null, payload text not null,
 state text not null default 'pending', attempts integer not null default 0,
 due timestamptz default now(), lease uuid, status integer, error text not null default ''
);
create index webhook_history on webhook_events(hook,created desc,id desc);
create index webhook_queue on webhook_events(hook,due,created,id) where due is not null;
create index webhook_retention on webhook_events(created);

create table release_checks(
 sha256 text not null, generation bigint not null, revision uuid not null unique,
 report text, block_reason text not null, actor text not null, recorded timestamptz not null default now(),
 primary key(sha256,generation)
);
create table release_proofs(
 build_id uuid not null, target_instance uuid not null, sha256 text not null, revision uuid not null references release_checks(revision),
 actor text not null, created timestamptz not null default now(), policy text not null
);
