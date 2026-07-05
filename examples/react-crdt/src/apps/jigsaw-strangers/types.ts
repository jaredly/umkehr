export type JigsawStrangersRoute =
    | {kind: 'home'}
    | {kind: 'create-private'}
    | {kind: 'saved-games'}
    | {kind: 'joining'; gameId: string; peerId: string}
    | {kind: 'playing'; gameId: string; source: 'created' | 'resumed' | 'joined'}
    | {kind: 'error'; message: string; recoverTo?: 'home' | 'saved-games'};
