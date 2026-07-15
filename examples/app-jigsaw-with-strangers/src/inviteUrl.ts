export type InviteParams = {
    gameId: string;
    peerId: string;
};

export function parseInviteUrl(input: string | URL): InviteParams | null {
    const url = urlFrom(input);
    const gameId = url.searchParams.get('game')?.trim() ?? '';
    const peerId = url.searchParams.get('peer')?.trim() ?? '';
    if (!gameId || !peerId) return null;
    return {gameId, peerId};
}

export function createInviteUrl(input: string | URL, params: InviteParams): string {
    const url = urlFrom(input);
    url.search = '';
    url.hash = '';
    url.searchParams.set('game', params.gameId.trim());
    url.searchParams.set('peer', params.peerId.trim());
    return url.toString();
}

function urlFrom(input: string | URL): URL {
    return input instanceof URL ? new URL(input.toString()) : new URL(input, 'http://localhost/');
}
