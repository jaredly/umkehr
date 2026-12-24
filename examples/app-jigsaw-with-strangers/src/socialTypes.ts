export const jigsawStrangersSocialKind = 'jigsaw-strangers:social';

export const jigsawStrangersSocialDataType = 'jigsaw-strangers:social';

export type JigsawStrangersSocialData = {
    type: typeof jigsawStrangersSocialDataType;
    message: JigsawSocialMessage;
};

export type JigsawSocialProfileMessage = {
    kind: 'profile';
    id: string;
    actor: string;
    sentAt: string;
    name: string;
    color: string;
};

export type JigsawSocialPresenceMessage = {
    kind: 'presence';
    id: string;
    actor: string;
    sentAt: string;
    status: 'active' | 'idle';
};

export type JigsawSocialCursorMessage = {
    kind: 'cursor';
    id: string;
    actor: string;
    sentAt: string;
    boardX: number;
    boardY: number;
    viewportX: number;
    viewportY: number;
    subBoardId?: string;
    dragging: boolean;
};

export type JigsawSocialChatMessage = {
    kind: 'chat';
    id: string;
    actor: string;
    sentAt: string;
    text: string;
};

export type JigsawSocialMessage =
    | JigsawSocialProfileMessage
    | JigsawSocialPresenceMessage
    | JigsawSocialCursorMessage
    | JigsawSocialChatMessage;

export type JigsawSocialProfile = {
    actor: string;
    name: string;
    color: string;
};
