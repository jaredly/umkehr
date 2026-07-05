import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
    createInitialJigsawBoardLocalLayout,
    JigsawBoard,
    reshuffleJigsawBoardLocalLayout,
    type JigsawBoardLocalLayout,
    type JigsawBoardStats,
} from '../jigsaw/JigsawBoard';
import {jigsawCrdtRuntime} from '../jigsaw/JigsawApp';
import {createInviteUrl} from './inviteUrl';
import {createLocalJigsawTransport} from './localTransport';
import {ensurePrivateJigsawSessionArtifactsLoaded} from './privateGame';
import {savePrivateJigsawGameSession} from './privateGamePersistence';
import type {JigsawStrangersRoute, PrivateJigsawGameSession} from './types';

export function JigsawStrangersPlaying({
    session,
    source,
    setRoute,
}: {
    session: PrivateJigsawGameSession;
    source: 'created' | 'resumed' | 'joined';
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const initialSession = useMemo(() => {
        ensurePrivateJigsawSessionArtifactsLoaded(session);
        return session;
    }, [session]);
    const sessionRef = useRef(initialSession);
    const [saveError, setSaveError] = useState<string | null>(null);
    const transport = useMemo(() => createLocalJigsawTransport(), []);

    useEffect(() => {
        sessionRef.current = initialSession;
    }, [initialSession]);

    const saveHistory = useCallback((history: PrivateJigsawGameSession['history']) => {
        const nextSession: PrivateJigsawGameSession = {
            ...sessionRef.current,
            updatedAt: new Date().toISOString(),
            history,
        };
        sessionRef.current = nextSession;
        savePrivateJigsawGameSession(nextSession)
            .then(() => setSaveError(null))
            .catch(() => setSaveError('Could not save the latest move.'));
    }, []);

    return (
        <jigsawCrdtRuntime.Provider
            initial={initialSession.history}
            transport={transport}
            save={saveHistory}
        >
            <JigsawStrangersGame
                session={initialSession}
                source={source}
                saveError={saveError}
                setRoute={setRoute}
            />
        </jigsawCrdtRuntime.Provider>
    );
}

function JigsawStrangersGame({
    session,
    source,
    saveError,
    setRoute,
}: {
    session: PrivateJigsawGameSession;
    source: 'created' | 'resumed' | 'joined';
    saveError: string | null;
    setRoute(route: JigsawStrangersRoute): void;
}) {
    const editor = jigsawCrdtRuntime.useEditorContext();
    const [showPreviewImage, setShowPreviewImage] = useState(false);
    const [localLayout, setLocalLayout] = useState<JigsawBoardLocalLayout>(() =>
        createInitialJigsawBoardLocalLayout(),
    );
    const [stats, setStats] = useState<JigsawBoardStats | null>(null);
    const [clueRequestId, setClueRequestId] = useState(0);
    const placeholderInvite = createInviteUrl(
        typeof window === 'undefined' ? 'http://localhost/jigsaw-strangers.html' : window.location.href,
        {gameId: session.gameId, peerId: 'peer-pending'},
    );

    return (
        <main className="jigsawStrangersGameShell">
            <header className="jigsawStrangersHeader">
                <div>
                    <strong>{session.title}</strong>
                    <span>
                        {sourceLabel(source)}
                        {stats ? ` · ${stats.solvedConnections}/${stats.totalConnections} joins` : ''}
                    </span>
                    {saveError ? <span role="alert">{saveError}</span> : null}
                </div>
                <div className="jigsawStrangersHeaderActions">
                    <button
                        type="button"
                        className={showPreviewImage ? 'active' : undefined}
                        aria-pressed={showPreviewImage}
                        onClick={() => setShowPreviewImage((current) => !current)}
                    >
                        {showPreviewImage ? 'Hide preview' : 'Show preview'}
                    </button>
                    <button
                        type="button"
                        onClick={() =>
                            setLocalLayout((current) =>
                                reshuffleJigsawBoardLocalLayout(current, editor.latest()),
                            )
                        }
                    >
                        Reshuffle
                    </button>
                    <button
                        type="button"
                        onClick={() => setClueRequestId((current) => current + 1)}
                        disabled={!stats?.hasClue}
                    >
                        Clue
                    </button>
                    <button type="button" disabled title={placeholderInvite}>
                        Copy invite
                    </button>
                    <button type="button" onClick={() => setRoute({kind: 'home'})}>
                        Home
                    </button>
                </div>
            </header>
            <JigsawBoard
                editor={editor}
                showPreviewImage={showPreviewImage}
                localLayout={localLayout}
                onLocalLayoutChange={setLocalLayout}
                clueRequestId={clueRequestId}
                onStatsChange={setStats}
                className="jigsawStrangersBoard"
            />
        </main>
    );
}

function sourceLabel(source: 'created' | 'resumed' | 'joined') {
    if (source === 'created') return 'Created locally';
    if (source === 'resumed') return 'Resumed locally';
    return 'Joined by invite';
}
