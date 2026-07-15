import type {JigsawSocialMessage, JigsawSocialProfile} from './socialTypes';

export type SocialActorStatus = 'active' | 'idle' | 'offline';

export type SocialActorState = {
    actor: string;
    profile: JigsawSocialProfile;
    lastSeenAt: string;
    status: SocialActorStatus;
};

export type SocialChatEntry = Extract<JigsawSocialMessage, {kind: 'chat'}>;

export type SocialCursor = Extract<JigsawSocialMessage, {kind: 'cursor'}>;

export type SocialMeshPeer = {
    actor?: string;
    open?: boolean;
};

export type JigsawSocialState = {
    actors: Record<string, SocialActorState>;
    chats: SocialChatEntry[];
    cursors: Record<string, SocialCursor>;
    unreadCount: number;
    seenIds: Record<string, true>;
    seenOrder: string[];
};

export const socialIdleAfterMs = 60_000;
export const socialOfflineAfterMs = 5 * 60_000;
export const socialCursorStaleAfterMs = 15_000;
export const socialSeenIdLimit = 512;

export function createJigsawSocialState(
    localProfile: JigsawSocialProfile,
    now = new Date(),
): JigsawSocialState {
    return {
        actors: {
            [localProfile.actor]: {
                actor: localProfile.actor,
                profile: localProfile,
                lastSeenAt: now.toISOString(),
                status: 'active',
            },
        },
        chats: [],
        cursors: {},
        unreadCount: 0,
        seenIds: {},
        seenOrder: [],
    };
}

export function applySocialMessage(
    state: JigsawSocialState,
    message: JigsawSocialMessage,
    options: {localActor: string; chatOpen: boolean; now?: Date},
): JigsawSocialState {
    if (message.kind !== 'cursor' && state.seenIds[message.id]) return state;
    const seen = message.kind === 'cursor' ? null : addSeenId(state, message.id);
    const actors = {...state.actors};
    const previous = actors[message.actor];
    const profile =
        message.kind === 'profile'
            ? {actor: message.actor, name: message.name, color: message.color}
            : (previous?.profile ?? fallbackProfile(message.actor));
    actors[message.actor] = {
        actor: message.actor,
        profile,
        lastSeenAt: message.sentAt,
        status: message.kind === 'presence' ? message.status : 'active',
    };

    if (message.kind === 'chat') {
        return {
            ...state,
            actors,
            chats: [...state.chats, message].slice(-100),
            unreadCount:
                options.chatOpen || message.actor === options.localActor
                    ? state.unreadCount
                    : state.unreadCount + 1,
            seenIds: seen!.ids,
            seenOrder: seen!.order,
        };
    }

    if (message.kind === 'cursor') {
        const current = state.cursors[message.actor];
        if (current && current.sentAt > message.sentAt) return state;
        if (current === message) return state;
        return {
            ...state,
            actors,
            cursors: {...state.cursors, [message.actor]: message},
        };
    }

    return {...state, actors, seenIds: seen!.ids, seenOrder: seen!.order};
}

function addSeenId(state: JigsawSocialState, id: string) {
    const order = [...state.seenOrder, id];
    const ids = {...state.seenIds, [id]: true as const};
    while (order.length > socialSeenIdLimit) {
        delete ids[order.shift()!];
    }
    return {ids, order};
}

export function clearSocialUnread(state: JigsawSocialState): JigsawSocialState {
    return state.unreadCount === 0 ? state : {...state, unreadCount: 0};
}

export function applyMeshConnectionPresence(
    state: JigsawSocialState,
    peers: readonly SocialMeshPeer[],
    options: {localActor: string; now?: Date},
): JigsawSocialState {
    const byActor = new Map<string, boolean>();
    for (const peer of peers) {
        if (!peer.actor || peer.actor === options.localActor) continue;
        byActor.set(peer.actor, (byActor.get(peer.actor) ?? false) || peer.open === true);
    }
    if (byActor.size === 0) return state;

    const now = options.now ?? new Date();
    const nowIso = now.toISOString();
    let actors = state.actors;
    let cursors = state.cursors;
    let changed = false;

    for (const [actor, open] of byActor) {
        const current = actors[actor];
        const status: SocialActorStatus = open
            ? current?.status === 'offline'
                ? 'active'
                : (current?.status ?? 'active')
            : 'offline';
        const next: SocialActorState = {
            actor,
            profile: current?.profile ?? fallbackProfile(actor),
            lastSeenAt: open ? (current?.lastSeenAt ?? nowIso) : nowIso,
            status,
        };
        if (
            !current ||
            current.status !== next.status ||
            current.lastSeenAt !== next.lastSeenAt ||
            current.profile !== next.profile
        ) {
            if (actors === state.actors) actors = {...state.actors};
            actors[actor] = next;
            changed = true;
        }
        if (!open && cursors[actor]) {
            if (cursors === state.cursors) cursors = {...state.cursors};
            delete cursors[actor];
            changed = true;
        }
    }

    return changed ? {...state, actors, cursors} : state;
}

export function ageSocialState(state: JigsawSocialState, now = new Date()): JigsawSocialState {
    const nowMs = now.getTime();
    const actors = Object.fromEntries(
        Object.entries(state.actors).map(([actor, entry]) => {
            const age = nowMs - Date.parse(entry.lastSeenAt);
            const status =
                age > socialOfflineAfterMs
                    ? 'offline'
                    : age > socialIdleAfterMs
                      ? 'idle'
                      : entry.status;
            return [actor, {...entry, status}];
        }),
    );
    const cursors = Object.fromEntries(
        Object.entries(state.cursors).filter(([, cursor]) => {
            const age = nowMs - Date.parse(cursor.sentAt);
            return Number.isFinite(age) && age <= socialCursorStaleAfterMs;
        }),
    );
    return {...state, actors, cursors};
}

function fallbackProfile(actor: string): JigsawSocialProfile {
    return {
        actor,
        name: `Player ${actor.replace(/[^a-zA-Z0-9]/g, '').slice(-4) || '0000'}`,
        color: '#475569',
    };
}
