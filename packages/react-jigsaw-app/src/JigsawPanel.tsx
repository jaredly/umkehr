import {useCallback, useEffect, useState} from 'react';
import type {AppEditorContext, GridSlot} from '@umkehr/react-crdt-app';
import type {JigsawEphemeralData, JigsawState} from './model.js';
import {
    createInitialJigsawBoardLocalLayout,
    createInitialJigsawSubBoardLocalState,
    downloadJigsawStateSnapshot,
    JigsawBoard,
    reshuffleJigsawBoardLocalLayout,
    saveJigsawSubBoardLocalState,
    type JigsawBoardBackgroundMode,
    type JigsawBoardLocalLayout,
    type JigsawBoardStats,
    type JigsawSubBoardLocalState,
} from './JigsawBoard.js';
import {formatJigsawCompletionPercent} from './jigsaw.js';

export function JigsawPanel({
    editor,
    actor,
    title,
    gridSlot = 'full',
    readOnly = false,
    localUiStorageKey,
}: {
    editor: AppEditorContext<JigsawState, 'type', JigsawEphemeralData>;
    actor: string;
    title: string;
    gridSlot?: GridSlot | 'full';
    readOnly?: boolean;
    localUiStorageKey?: string;
}) {
    const [showPreviewImage, setShowPreviewImage] = useState(false);
    const [localLayout, setLocalLayout] = useState<JigsawBoardLocalLayout>(() =>
        createInitialJigsawBoardLocalLayout(),
    );
    const [subBoardLocalState, setSubBoardLocalState] = useState<JigsawSubBoardLocalState>(() =>
        createInitialJigsawSubBoardLocalState(localUiStorageKey),
    );
    const [stats, setStats] = useState<JigsawBoardStats | null>(null);
    const [clueRequestId, setClueRequestId] = useState(0);
    const [boardBackgroundMode, setBoardBackgroundMode] =
        useState<JigsawBoardBackgroundMode>('light');

    const reshuffle = useCallback(() => {
        setLocalLayout((current) => reshuffleJigsawBoardLocalLayout(current, editor.latest()));
    }, [editor]);

    useEffect(() => {
        const timeout = window.setTimeout(
            () => saveJigsawSubBoardLocalState(localUiStorageKey, subBoardLocalState),
            150,
        );
        return () => window.clearTimeout(timeout);
    }, [localUiStorageKey, subBoardLocalState]);

    useEffect(() => {
        const flush = () => saveJigsawSubBoardLocalState(localUiStorageKey, subBoardLocalState);
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') flush();
        };
        window.addEventListener('pagehide', flush);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            window.removeEventListener('pagehide', flush);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [localUiStorageKey, subBoardLocalState]);

    return (
        <section
            className={`jigsawPanel ${
                gridSlot === 'left' ? 'leftPanel' : gridSlot === 'right' ? 'rightPanel' : ''
            }`}
            data-testid="jigsaw-panel"
        >
            <header className="jigsawHeader">
                <div>
                    <h1>{title}</h1>
                    <p className="jigsawStatusLine">
                        <span>
                            {stats?.title ?? 'Puzzle'} ·{' '}
                            {formatJigsawCompletionPercent(stats?.completionRatio ?? 0)}
                        </span>
                        {stats?.completed ? (
                            <span className="jigsawCompletedBadge">Completed</span>
                        ) : null}
                    </p>
                </div>
                <div className="jigsawActions">
                    <button
                        type="button"
                        className={showPreviewImage ? 'active' : undefined}
                        aria-pressed={showPreviewImage}
                        onClick={() => setShowPreviewImage((current) => !current)}
                    >
                        {showPreviewImage ? 'Hide preview' : 'Show preview'}
                    </button>
                    <button type="button" onClick={reshuffle}>
                        Reshuffle
                    </button>
                    {/*
                        Disabling clue functionality
                        <button
                        type="button"
                        onClick={() => setClueRequestId((current) => current + 1)}
                        disabled={readOnly || !stats?.hasClue}
                    >
                        Clue
                    </button>*/}
                    <button
                        type="button"
                        onClick={() =>
                            downloadJigsawStateSnapshot(localLayout.board, editor.latest(), title)
                        }
                    >
                        Download state
                    </button>
                    <button
                        type="button"
                        onClick={() => editor.undo()}
                        disabled={readOnly || !editor.canUndo()}
                    >
                        Undo
                    </button>
                    <button
                        type="button"
                        onClick={() => editor.redo()}
                        disabled={readOnly || !editor.canRedo()}
                    >
                        Redo
                    </button>
                </div>
            </header>
            <JigsawBoard
                editor={editor}
                readOnly={readOnly}
                showPreviewImage={showPreviewImage}
                localLayout={localLayout}
                onLocalLayoutChange={setLocalLayout}
                subBoardLocalState={subBoardLocalState}
                onSubBoardLocalStateChange={setSubBoardLocalState}
                clueRequestId={clueRequestId}
                onStatsChange={setStats}
                boardBackgroundMode={boardBackgroundMode}
                onBoardBackgroundModeChange={setBoardBackgroundMode}
                localActor={actor}
            />
        </section>
    );
}
