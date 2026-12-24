import {useState} from 'react';
import {JigsawStrangersCreate} from './JigsawStrangersCreate';
import {JigsawStrangersError} from './JigsawStrangersError';
import {JigsawStrangersHome} from './JigsawStrangersHome';
import {JigsawStrangersJoining} from './JigsawStrangersJoining';
import {JigsawStrangersPlaying} from './JigsawStrangersPlaying';
import {JigsawStrangersPersistedJoining} from './JigsawStrangersPersistedJoining';
import {JigsawStrangersPublicJoining} from './JigsawStrangersPublicJoining';
import {JigsawStrangersResuming} from './JigsawStrangersResuming';
import {initialRouteFromUrl} from './routes';
import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersApp({initialUrl}: {initialUrl?: string | URL} = {}) {
    const [route, setRoute] = useState<JigsawStrangersRoute>(() =>
        initialRouteFromUrl(initialUrl ?? window.location.href),
    );

    return <JigsawStrangersRouteView route={route} setRoute={setRoute} />;
}

export function JigsawStrangersRouteView({
    route,
    setRoute,
}: {
    route: JigsawStrangersRoute;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    switch (route.kind) {
        case 'home':
            return <JigsawStrangersHome setRoute={setRoute} />;
        case 'create':
            return (
                <JigsawStrangersCreate
                    visibility={route.visibility}
                    persisted={route.persisted}
                    setRoute={setRoute}
                />
            );
        case 'resuming':
            return <JigsawStrangersResuming gameId={route.gameId} setRoute={setRoute} />;
        case 'joining':
            return (
                <JigsawStrangersJoining
                    gameId={route.gameId}
                    peerId={route.peerId}
                    setRoute={setRoute}
                />
            );
        case 'joining-public':
            return <JigsawStrangersPublicJoining gameId={route.gameId} setRoute={setRoute} />;
        case 'joining-persisted':
            return (
                <JigsawStrangersPersistedJoining
                    gameId={route.gameId}
                    inviteToken={route.inviteToken}
                    setRoute={setRoute}
                />
            );
        case 'playing':
            return (
                <JigsawStrangersPlaying
                    session={route.session}
                    source={route.source}
                    persistedInviteToken={route.persistedInviteToken}
                    setRoute={setRoute}
                />
            );
        case 'error':
            return (
                <JigsawStrangersError
                    message={route.message}
                    recoverTo={route.recoverTo}
                    setRoute={setRoute}
                />
            );
    }
}
