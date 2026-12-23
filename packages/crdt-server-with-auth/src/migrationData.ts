import type {Migration} from './migrations';

export const authenticatedCrdtMigrations: readonly Migration[] = [
    {
        id: '001_better_auth.sql',
        sql: `create table "user" (
    "id" text not null primary key,
    "name" text not null,
    "email" text not null unique,
    "emailVerified" integer not null,
    "image" text,
    "createdAt" date not null,
    "updatedAt" date not null,
    "archivedAt" date,
    "profileComplete" integer not null default 0
);

create table "session" (
    "id" text not null primary key,
    "expiresAt" date not null,
    "token" text not null unique,
    "createdAt" date not null,
    "updatedAt" date not null,
    "ipAddress" text,
    "userAgent" text,
    "userId" text not null references "user" ("id") on delete cascade
);

create table "account" (
    "id" text not null primary key,
    "accountId" text not null,
    "providerId" text not null,
    "userId" text not null references "user" ("id") on delete cascade,
    "accessToken" text,
    "refreshToken" text,
    "idToken" text,
    "accessTokenExpiresAt" date,
    "refreshTokenExpiresAt" date,
    "scope" text,
    "password" text,
    "createdAt" date not null,
    "updatedAt" date not null
);

create table "verification" (
    "id" text not null primary key,
    "identifier" text not null,
    "value" text not null,
    "expiresAt" date not null,
    "createdAt" date not null,
    "updatedAt" date not null
);

create table "passkey" (
    "id" text not null primary key,
    "name" text,
    "publicKey" text not null,
    "userId" text not null references "user" ("id") on delete cascade,
    "credentialID" text not null,
    "counter" integer not null,
    "deviceType" text not null,
    "backedUp" integer not null,
    "transports" text,
    "createdAt" date,
    "aaguid" text
);

create index "session_userId_idx" on "session" ("userId");
create index "account_userId_idx" on "account" ("userId");
create index "verification_identifier_idx" on "verification" ("identifier");
create index "passkey_userId_idx" on "passkey" ("userId");
create index "passkey_credentialID_idx" on "passkey" ("credentialID");`,
    },
    {
        id: '002_documents_and_access.sql',
        sql: `create table documents (
    docId text primary key,
    appId text not null default '',
    schemaVersion integer not null default 1,
    schemaFingerprintHash text not null default '',
    schemaFingerprint text not null,
    artifactsJson text not null default '[]'
);

create table document_metadata (
    docId text primary key references documents (docId) on delete cascade,
    title text not null,
    sizeLabel text not null,
    sizeRank integer not null,
    createdAt text not null,
    lastAccessedAt text not null,
    public integer not null default 0 check (public in (0, 1))
);

create table branches (
    docId text not null references documents (docId) on delete cascade,
    branchId text not null,
    name text not null,
    nameKey text not null,
    sourceBranchId text,
    forkEventIndex integer,
    nextEventIndex integer not null,
    createdAt text not null,
    updatedAt text not null,
    primary key (docId, branchId),
    unique (docId, nameKey)
);

create table branch_events (
    docId text not null,
    branchId text not null,
    eventIndex integer not null,
    kind text not null,
    origin text,
    hlcTimestamp text,
    mergeId text,
    receivedAt text not null,
    payloadJson text not null,
    primary key (docId, branchId, eventIndex),
    foreign key (docId, branchId) references branches (docId, branchId) on delete cascade
);

create unique index branch_events_update_hlc_idx
    on branch_events (docId, branchId, hlcTimestamp)
    where hlcTimestamp is not null;
create index branch_events_doc_branch_idx
    on branch_events (docId, branchId, eventIndex);

create table archived_documents (
    docId text not null,
    schemaFingerprintHash text not null,
    schemaVersion integer not null,
    schemaFingerprint text not null,
    archivedAt text not null,
    branchesJson text not null,
    eventsJson text not null,
    primary key (docId, schemaFingerprintHash)
);

create table migration_locks (
    docId text primary key references documents (docId) on delete cascade,
    ownerActor text not null,
    ownerUserId text not null references "user" (id),
    ownerSessionId text not null,
    sourceSchemaVersion integer not null,
    sourceSchemaFingerprint text not null,
    sourceSchemaFingerprintHash text not null,
    targetSchemaVersion integer not null,
    targetSchemaFingerprint text not null,
    targetSchemaFingerprintHash text not null,
    updatedAt text not null
);

create table document_access (
    userId text not null references "user" (id) on delete restrict,
    docId text not null references documents (docId) on delete cascade,
    accessLevel text not null check (accessLevel in ('read', 'write', 'admin')),
    createdByUserId text not null references "user" (id) on delete restrict,
    createdAt text not null,
    updatedAt text not null,
    primary key (userId, docId)
);

create index document_access_doc_level_idx on document_access (docId, accessLevel);

create table user_invite (
    id text primary key,
    creatorUserId text references "user" (id) on delete restrict,
    invitedEmail text not null,
    tokenDigest text not null unique,
    expiresAt text not null,
    consumedAt text,
    consumedByUserId text references "user" (id) on delete restrict,
    cancelledAt text,
    createdAt text not null
);

create index user_invite_email_idx on user_invite (invitedEmail, expiresAt);

create table document_access_invite (
    id text primary key,
    invitingUserId text not null references "user" (id) on delete restrict,
    invitedEmail text not null,
    docId text not null references documents (docId) on delete cascade,
    accessLevel text not null check (accessLevel in ('read', 'write', 'admin')),
    tokenDigest text not null unique,
    expiresAt text not null,
    acceptedAt text,
    acceptedByUserId text references "user" (id) on delete restrict,
    cancelledAt text,
    createdAt text not null,
    updatedAt text not null
);

create index document_access_invite_email_idx
    on document_access_invite (invitedEmail, expiresAt);
create index document_access_invite_doc_idx
    on document_access_invite (docId, expiresAt);

create table audit_event (
    id text primary key,
    kind text not null,
    actorUserId text references "user" (id) on delete restrict,
    targetUserId text references "user" (id) on delete restrict,
    docId text references documents (docId) on delete set null,
    detailsJson text not null default '{}',
    createdAt text not null
);

create index audit_event_created_idx on audit_event (createdAt);
create index audit_event_doc_idx on audit_event (docId, createdAt);`,
    },
    {
        id: '003_branch_snapshots.sql',
        sql: `create table branch_snapshots (
    docId text not null,
    branchId text not null,
    throughEventIndex integer not null,
    schemaVersion integer not null,
    schemaFingerprintHash text not null,
    revision text not null,
    generatedAt text not null,
    payloadJson text not null,
    primary key (docId, branchId),
    foreign key (docId, branchId) references branches (docId, branchId) on delete cascade
);`,
    },
    {
        id: '004_crdt_sessions.sql',
        sql: `create table crdt_session (
    sessionId text primary key,
    userId text references "user" (id) on delete restrict,
    createdAt text not null,
    updatedAt text not null,
    claimedAt text
);

create index crdt_session_user_idx on crdt_session (userId);`,
    },
    {
        id: '005_document_provisioning.sql',
        sql: `create table document_provisioning (
    provisioningId text primary key,
    userId text not null references "user" (id) on delete restrict,
    docId text not null references documents (docId) on delete cascade,
    createdAt text not null,
    unique (userId, docId)
);

create index document_provisioning_user_idx on document_provisioning (userId, createdAt);`,
    },
] as const;
