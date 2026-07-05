import {useState} from 'react';
import {JigsawStrangersCreate} from './JigsawStrangersCreate';
import {JigsawStrangersError} from './JigsawStrangersError';
import {JigsawStrangersHome} from './JigsawStrangersHome';
import {JigsawStrangersJoining} from './JigsawStrangersJoining';
import {JigsawStrangersPlaying} from './JigsawStrangersPlaying';
import {JigsawStrangersSavedGames} from './JigsawStrangersSavedGames';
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
        case 'create-private':
            return <JigsawStrangersCreate setRoute={setRoute} />;
        case 'saved-games':
            return <JigsawStrangersSavedGames setRoute={setRoute} />;
        case 'joining':
            return <JigsawStrangersJoining gameId={route.gameId} peerId={route.peerId} setRoute={setRoute} />;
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
