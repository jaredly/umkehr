export const schemaSql = `
create table if not exists public_games (
    game_id text primary key,
    kind text not null,
    metadata_json text not null,
    created_at text not null,
    archived_at text,
    creator_peer_id text not null,
    creator_ip text not null
);

create table if not exists game_peers (
    game_id text not null,
    peer_id text not null,
    actor text,
    first_seen_at text not null,
    last_seen_at text not null,
    primary key (game_id, peer_id),
    foreign key (game_id) references public_games(game_id) on delete cascade
);

create table if not exists game_admissions (
    game_id text not null,
    token_hash text primary key,
    peer_id text,
    created_at text not null,
    last_used_at text not null,
    foreign key (game_id) references public_games(game_id) on delete cascade
);

create table if not exists game_completion_reports (
    game_id text not null,
    peer_id text not null,
    completed integer not null default 1,
    completion_percent integer not null default 100,
    reported_at text not null,
    primary key (game_id, peer_id),
    foreign key (game_id) references public_games(game_id) on delete cascade
);

create index if not exists public_games_creator_created_idx
    on public_games(creator_ip, created_at);

create index if not exists public_games_kind_archive_created_idx
    on public_games(kind, archived_at, created_at);

create index if not exists public_games_archive_created_idx
    on public_games(archived_at, created_at);

create index if not exists game_peers_game_last_seen_idx
    on game_peers(game_id, last_seen_at);

create index if not exists game_admissions_game_peer_idx
    on game_admissions(game_id, peer_id);

create index if not exists game_admissions_last_used_idx
    on game_admissions(last_used_at);

create index if not exists game_completion_reports_game_reported_idx
    on game_completion_reports(game_id, reported_at);
`;
