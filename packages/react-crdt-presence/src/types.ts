import type {HlcTimestamp} from '@umkehr/crdt';

export type ServerPresenceSession = {
    actor: string;
    userId: string;
    sessionId: string;
    nickname: string;
    color: string;
    online: true;
    lastSeenAt: string;
    branchId?: string;
    selectionElementId?: string;
};

export type ServerPresenceUser = {
    userId: string;
    nickname: string;
    color: string;
    sessions: ServerPresenceSession[];
};

export type ServerLastEditStatusData = {
    actor: string;
    userId: string;
    sessionId: string;
    nickname: string;
    color: string;
    timestamp: HlcTimestamp;
    receivedAt: string;
};

export type ServerSelectionStatusData = {
    actor: string;
    userId: string;
    sessionId: string;
    nickname: string;
    color: string;
    elementId: string;
    receivedAt: string;
};
