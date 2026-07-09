import {useEffect, useRef, useState} from 'react';
import {JigsawStrangersCreate} from './JigsawStrangersCreate';
import {JigsawStrangersError} from './JigsawStrangersError';
import {JigsawStrangersHome} from './JigsawStrangersHome';
import {JigsawStrangersJoining} from './JigsawStrangersJoining';
import {JigsawStrangersPlaying} from './JigsawStrangersPlaying';
import {JigsawStrangersPublicLobby} from './JigsawStrangersPublicLobby';
import {JigsawStrangersPublicJoining} from './JigsawStrangersPublicJoining';
import {JigsawStrangersResuming} from './JigsawStrangersResuming';
import {JigsawStrangersSavedGames} from './JigsawStrangersSavedGames';
import {listSavedJigsawGames} from './privateGamePersistence';
import {initialRouteFromUrl} from './routes';
import type {JigsawStrangersRoute} from './types';

export function JigsawStrangersApp({initialUrl}: {initialUrl?: string | URL} = {}) {
    const [route, setRoute] = useState<JigsawStrangersRoute>(() =>
        initialRouteFromUrl(initialUrl ?? window.location.href),
    );
    const initialSavedGamesCheckStarted = useRef(false);

    useEffect(() => {
        if (route.kind !== 'home') return;
        if (initialSavedGamesCheckStarted.current) return;
        initialSavedGamesCheckStarted.current = true;
        let cancelled = false;
        listSavedJigsawGames()
            .then((games) => {
                if (!cancelled && games.length > 0) setRoute({kind: 'saved-games'});
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [route.kind]);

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
            return <JigsawStrangersCreate visibility={route.visibility} setRoute={setRoute} />;
        case 'create-private':
            return <JigsawStrangersCreate visibility="private" setRoute={setRoute} />;
        case 'public-lobby':
            return <JigsawStrangersPublicLobby setRoute={setRoute} />;
        case 'saved-games':
            return <JigsawStrangersSavedGames setRoute={setRoute} />;
        case 'resuming':
            return <JigsawStrangersResuming gameId={route.gameId} setRoute={setRoute} />;
        case 'joining':
            return <JigsawStrangersJoining gameId={route.gameId} peerId={route.peerId} setRoute={setRoute} />;
        case 'joining-public':
            return <JigsawStrangersPublicJoining gameId={route.gameId} setRoute={setRoute} />;
        case 'playing':
            return <JigsawStrangersPlaying session={route.session} source={route.source} setRoute={setRoute} />;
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
