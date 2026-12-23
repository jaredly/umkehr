export type InvitationUrlInput =
    | {kind: 'user-invite' | 'recovery'; token: string; email: string}
    | {kind: 'document-invite'; token: string; email: string; docId: string};

export type InvitationUrlBuilder = (input: InvitationUrlInput) => string;
