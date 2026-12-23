import {parseInviteUrl} from './inviteUrl';
import type {JigsawStrangersRoute} from './types';

export function initialRouteFromUrl(input: string | URL): JigsawStrangersRoute {
    const url = urlFrom(input);
    const gameId = url.searchParams.get('game')?.trim() ?? '';
    const hasGame = gameId.length > 0;
    const hasPeer = url.searchParams.has('peer');
    const persistedInvite = url.searchParams.get('invite')?.trim() ?? '';
    const hasPersistedInvite = url.searchParams.has('invite');
    if (isPersistedGameId(gameId) && isPersistedInviteToken(persistedInvite)) {
        return {kind: 'joining-persisted', gameId, inviteToken: persistedInvite};
    }
    if (hasPersistedInvite) {
        return {
            kind: 'error',
            message: 'That persisted game invite is invalid.',
            recoverTo: 'home',
        };
    }
    const invite = parseInviteUrl(url);
    if (invite) return {kind: 'joining', ...invite};
    if (hasGame && !hasPeer) return {kind: 'resuming', gameId};
    if (url.searchParams.has('game') || hasPeer) {
        return {
            kind: 'error',
            message: 'That invite link is missing a game or peer id.',
            recoverTo: 'home',
        };
    }
    return {kind: 'home'};
}

function isPersistedGameId(input: string) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input);
}

function isPersistedInviteToken(input: string) {
    return /^[A-Za-z0-9_-]{43}$/.test(input);
}

function urlFrom(input: string | URL): URL {
    return input instanceof URL ? new URL(input.toString()) : new URL(input, 'http://localhost/');
}
