import {parseInviteUrl} from './inviteUrl';
import type {JigsawStrangersRoute} from './types';

export function initialRouteFromUrl(input: string | URL): JigsawStrangersRoute {
    const url = urlFrom(input);
    const hasGame = url.searchParams.has('game');
    const hasPeer = url.searchParams.has('peer');
    const invite = parseInviteUrl(url);
    if (invite) return {kind: 'joining', ...invite};
    if (hasGame || hasPeer) {
        return {
            kind: 'error',
            message: 'That invite link is missing a game or peer id.',
            recoverTo: 'home',
        };
    }
    return {kind: 'home'};
}

export function createPlaceholderGameRoute(): JigsawStrangersRoute {
    return {
        kind: 'playing',
        gameId: randomId(),
        source: 'created',
    };
}

function randomId() {
    return globalThis.crypto?.randomUUID?.() ?? `game-${Date.now().toString(36)}`;
}

function urlFrom(input: string | URL): URL {
    return input instanceof URL ? new URL(input.toString()) : new URL(input, 'http://localhost/');
}
