import {parseInviteUrl} from './inviteUrl';
import type {JigsawStrangersRoute} from './types';

export function initialRouteFromUrl(input: string | URL): JigsawStrangersRoute {
    const url = urlFrom(input);
    const gameId = url.searchParams.get('game')?.trim() ?? '';
    const hasGame = gameId.length > 0;
    const hasPeer = url.searchParams.has('peer');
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

function urlFrom(input: string | URL): URL {
    return input instanceof URL ? new URL(input.toString()) : new URL(input, 'http://localhost/');
}
