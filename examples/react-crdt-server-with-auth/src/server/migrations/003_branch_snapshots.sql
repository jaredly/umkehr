create table branch_snapshots (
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
);
