import {createContext, useContext, type KeyboardEvent} from 'react';
import {createStore, type StoreApi} from 'zustand/vanilla';
import {useStoreWithEqualityFn} from 'zustand/traditional';
import {
    buildBlockDocumentView,
    buildEditorOverlayView,
    type BlockDocumentView,
    type EditorOverlayView,
} from '@umkehr/block-editor/editorView';
import {
    buildBlockEditorConnectedView,
    type BlockEditorConnectedView,
} from '@umkehr/block-editor/connectedEditorView';

import {
    applyLocalChange,
    nextReplicaTs,
    type DemoState,
    type EditorId,
    type Replica,
} from './blockEditorRuntime';
import {
    activeInlineMarkTypesFromRegistry,
    createBlockEditorRegistry,
    createAttachmentFromFile,
    defaultBlockEditorPlugins,
    deserializeAttachments,
    normalizeUserId,
    revokeAttachments,
    serializeAttachments,
    type AttachmentStore,
    type BlockEditorPlugin,
    type BlockEditorRegistry,
    type ImageAttachment,
    type SerializedImageAttachment,
    type MultiCommandResult,
    type PendingInlineMarks,
    type RetainedSelectionSet,
    type RichBlockMeta,
    type BlockEditorOrphanSlideDisplayMode,
    type BlockEditorSlideDeckUiState,
    type BlockEditorLiveOverlayInputs,
    type BlockEditorPerBlockUi,
    type PollEditorMode,
    slideChildren,
} from './editorInternals';
import {documentFixtures, fixtureById} from './documentFixtures';
import {
    KEY_PERF_SAMPLE_LIMIT,
    type KeyPerfSample,
    type KeyPerfSampleInput,
} from './KeyPerfMonitor';
import {
    appendHistoryAction,
    appendHistoryKeystroke,
    applyHistoryAction,
    initialHistoryState,
    parseHistoryExport,
    replayHistory,
    resetHistoryState,
    serializeHistory,
    setHistoryCursor,
    type HistoryAction,
    type HistoryState,
} from './history';
import {createRedoAction, createUndoAction} from './undoHistory';
import {
    actionsSharePrefix,
    deriveToolbarUndoState,
    overlayTransientSelections,
} from './editorAppUtils';

type UndoStates = Record<EditorId, ReturnType<typeof deriveToolbarUndoState>>;
type EditorDocumentViews = Record<EditorId, BlockDocumentView>;
type EditorOverlayViews = Record<EditorId, EditorOverlayView>;
type EditorConnectedRenderViews = Record<EditorId, BlockEditorConnectedView>;

const EMPTY_PENDING_INLINE_MARKS: PendingInlineMarks = {};

export type EditorLiveOverlayInput = BlockEditorLiveOverlayInputs;
export type EditorPerBlockUi = BlockEditorPerBlockUi;

type EditorLiveOverlayInputs = Record<EditorId, EditorLiveOverlayInput>;
type EditorPerBlockUiByEditor = Record<EditorId, EditorPerBlockUi>;

const initialLiveOverlayInput = (): EditorLiveOverlayInput => ({
    dragSelection: null,
    activeAnnotationBodySelection: null,
    pendingInlineMarks: EMPTY_PENDING_INLINE_MARKS,
    hasFocus: false,
    isExtendingSelection: false,
});

const initialLiveOverlayInputs = (): EditorLiveOverlayInputs => ({
    left: initialLiveOverlayInput(),
    right: initialLiveOverlayInput(),
});

const initialPerBlockUi = (): EditorPerBlockUi => ({
    pollModesByBlockId: {},
    slideDeckUiByBlockId: {},
    orphanSlideModesByBlockId: {},
});

const initialPerBlockUiByEditor = (): EditorPerBlockUiByEditor => ({
    left: initialPerBlockUi(),
    right: initialPerBlockUi(),
});

type ReplayCache = {
    actions: HistoryAction[];
    cursor: number;
    demo: DemoState;
};

export type EditorStoreState = {
    registry: BlockEditorRegistry<RichBlockMeta>;
    history: HistoryState;
    demo: DemoState;
    displayDemo: DemoState;
    transientSelections: Partial<Record<EditorId, RetainedSelectionSet>>;
    undoStates: UndoStates;
    documentViews: EditorDocumentViews;
    overlayViews: EditorOverlayViews;
    connectedRenderViews: EditorConnectedRenderViews;
    liveOverlayInputs: EditorLiveOverlayInputs;
    perBlockUi: EditorPerBlockUiByEditor;
    attachments: AttachmentStore;
    keyPerfSamples: KeyPerfSample[];
    historyStatus: string;
    undoStatus: Partial<Record<EditorId, string>>;
    historyResetSignal: number;
    rainbowLamportIds: boolean;
    userIds: Record<EditorId, string>;
    updateLiveOverlayInputs(
        editorId: EditorId,
        update: (current: EditorLiveOverlayInput) => EditorLiveOverlayInput,
    ): void;
    setPollMode(editorId: EditorId, blockId: string, mode: PollEditorMode): void;
    updatePollModesByBlockId(
        editorId: EditorId,
        update: (current: Readonly<Record<string, PollEditorMode>>) =>
            Readonly<Record<string, PollEditorMode>>,
    ): void;
    updateSlideDeckUi(
        editorId: EditorId,
        blockId: string,
        update: (current: BlockEditorSlideDeckUiState) => BlockEditorSlideDeckUiState,
    ): void;
    updateSlideDeckUiByBlockId(
        editorId: EditorId,
        update: (current: Readonly<Record<string, BlockEditorSlideDeckUiState>>) =>
            Readonly<Record<string, BlockEditorSlideDeckUiState>>,
    ): void;
    setOrphanSlideMode(
        editorId: EditorId,
        blockId: string,
        mode: BlockEditorOrphanSlideDisplayMode,
    ): void;
    updateOrphanSlideModesByBlockId(
        editorId: EditorId,
        update: (current: Readonly<Record<string, BlockEditorOrphanSlideDisplayMode>>) =>
            Readonly<Record<string, BlockEditorOrphanSlideDisplayMode>>,
    ): void;
    resetEditorUi(editorId: EditorId): void;
    runCommand(editorId: EditorId, command: (replica: Replica) => MultiCommandResult): void;
    updateCursor(cursor: number): void;
    toggleEditorOnline(editorId: EditorId): void;
    recordKeystroke(
        editorId: EditorId,
        blockId: string,
        event: KeyboardEvent<HTMLElement>,
    ): void;
    recordKeyPerfSample(sample: KeyPerfSampleInput): void;
    setRainbowLamportIds(value: boolean): void;
    updateUserId(editorId: EditorId, value: string): void;
    exportHistory(): void;
    importHistoryFile(file: File): Promise<void>;
    resetHistory(): void;
    replaceDocumentFromFixture(fixtureId: string): Promise<void>;
    runUndoCommand(editorId: EditorId, direction: 'undo' | 'redo'): void;
    createImageAttachment(file: File): Promise<ImageAttachment>;
    mergeSerializedAttachments(attachments: SerializedImageAttachment[]): void;
    dispose(): void;
};

export type EditorStore = StoreApi<EditorStoreState>;

export type CreateEditorStoreOptions = {
    plugins?: readonly BlockEditorPlugin<RichBlockMeta>[];
};

export const EditorStoreContext = createContext<EditorStore | null>(null);

export const useEditorStoreApi = (): EditorStore => {
    const store = useContext(EditorStoreContext);
    if (!store) throw new Error('EditorStoreContext is missing.');
    return store;
};

export const useEditorStore = <Selected,>(
    selector: (state: EditorStoreState) => Selected,
    equalityFn?: (left: Selected, right: Selected) => boolean,
): Selected => {
    const store = useEditorStoreApi();
    return useStoreWithEqualityFn(store, selector, equalityFn);
};

export const createEditorStore = ({
    plugins = defaultBlockEditorPlugins,
}: CreateEditorStoreOptions = {}): EditorStore => {
    const registry = createBlockEditorRegistry(plugins);
    const activeInlineMarkTypes = activeInlineMarkTypesFromRegistry(registry);
    const floatingDestinationEnabled = Boolean(
        registry.destinationRenderers.get('floating')?.length,
    );
    let replayCache: ReplayCache | null = null;
    let nextKeyPerfSampleId = 1;

    const overlayView = (
        editorId: EditorId,
        documentView: BlockDocumentView,
        selection: RetainedSelectionSet,
        inputs: EditorLiveOverlayInput,
        previousView?: EditorOverlayView,
    ): EditorOverlayView =>
        buildEditorOverlayView({
            documentView,
            selection,
            previousView,
            dragSelection: inputs.dragSelection,
            activeAnnotationBodySelection: inputs.activeAnnotationBodySelection,
            floatingDestinationEnabled,
            pendingInlineMarks: inputs.pendingInlineMarks,
            activeInlineMarkTypes,
            hasFocus: inputs.hasFocus,
            isExtendingSelection: inputs.isExtendingSelection,
        });

    const normalizeSlideDeckUi = (
        editorId: EditorId,
        blockId: string,
        value: BlockEditorSlideDeckUiState | undefined,
        state: DemoState,
    ): BlockEditorSlideDeckUiState => {
        const slides = slideChildren(state[editorId].state, blockId);
        const currentSlideId =
            value?.currentSlideId && slides.includes(value.currentSlideId)
                ? value.currentSlideId
                : slides[0] ?? null;
        return {
            mode: value?.mode ?? 'overview',
            currentSlideId,
            fullScreen: value?.fullScreen ?? false,
        };
    };

    const normalizePerBlockUi = (
        editorId: EditorId,
        ui: EditorPerBlockUi,
        displayDemo: DemoState,
    ): EditorPerBlockUi => {
        let changed = false;
        const slideDeckUiByBlockId: Record<string, BlockEditorSlideDeckUiState> = {};
        for (const [blockId, current] of Object.entries(ui.slideDeckUiByBlockId)) {
            const normalized = normalizeSlideDeckUi(editorId, blockId, current, displayDemo);
            const next =
                current.mode === normalized.mode &&
                current.currentSlideId === normalized.currentSlideId &&
                current.fullScreen === normalized.fullScreen
                    ? current
                    : normalized;
            if (next !== current) changed = true;
            slideDeckUiByBlockId[blockId] = next;
        }
        return changed ? {...ui, slideDeckUiByBlockId} : ui;
    };

    const replayDemo = (history: HistoryState): DemoState => {
        const cached = replayCache;
        if (cached && cached.actions === history.actions && cached.cursor === history.cursor) {
            return cached.demo;
        }
        if (
            cached &&
            history.cursor === cached.cursor + 1 &&
            history.actions.length >= history.cursor &&
            actionsSharePrefix(history.actions, cached.actions, cached.cursor)
        ) {
            const nextDemo = applyHistoryAction(cached.demo, history.actions[history.cursor - 1]);
            replayCache = {
                actions: history.actions,
                cursor: history.cursor,
                demo: nextDemo,
            };
            return nextDemo;
        }

        const nextDemo = replayHistory(history.actions, history.cursor);
        replayCache = {actions: history.actions, cursor: history.cursor, demo: nextDemo};
        return nextDemo;
    };

    const runtime = (
        history: HistoryState,
        transientSelections: Partial<Record<EditorId, RetainedSelectionSet>>,
        previous?: Pick<
            EditorStoreState,
            | 'documentViews'
            | 'overlayViews'
            | 'connectedRenderViews'
            | 'liveOverlayInputs'
            | 'perBlockUi'
            | 'attachments'
            | 'rainbowLamportIds'
        >,
        liveOverlayInputs = previous?.liveOverlayInputs ?? initialLiveOverlayInputs(),
        previousPerBlockUi = previous?.perBlockUi ?? initialPerBlockUiByEditor(),
        attachments = previous?.attachments ?? new Map(),
        rainbowLamportIds = previous?.rainbowLamportIds ?? false,
    ): Pick<
        EditorStoreState,
        | 'demo'
        | 'displayDemo'
        | 'undoStates'
        | 'documentViews'
        | 'overlayViews'
        | 'connectedRenderViews'
        | 'liveOverlayInputs'
        | 'perBlockUi'
    > => {
        const demo = replayDemo(history);
        const displayDemo = overlayTransientSelections(demo, transientSelections);
        const documentViews: EditorDocumentViews = {
            left: buildBlockDocumentView({
                state: displayDemo.left.state,
                registry,
                previousView: previous?.documentViews.left,
            }),
            right: buildBlockDocumentView({
                state: displayDemo.right.state,
                registry,
                previousView: previous?.documentViews.right,
            }),
        };
        const overlayViews: EditorOverlayViews = {
            left: overlayView(
                'left',
                documentViews.left,
                displayDemo.left.selection,
                liveOverlayInputs.left,
                previous?.overlayViews.left,
            ),
            right: overlayView(
                'right',
                documentViews.right,
                displayDemo.right.selection,
                liveOverlayInputs.right,
                previous?.overlayViews.right,
            ),
        };
        const perBlockUi: EditorPerBlockUiByEditor = {
            left: normalizePerBlockUi('left', previousPerBlockUi.left, displayDemo),
            right: normalizePerBlockUi('right', previousPerBlockUi.right, displayDemo),
        };
        const connectedRenderViews: EditorConnectedRenderViews = {
            left: buildBlockEditorConnectedView({
                documentView: documentViews.left,
                overlayView: overlayViews.left,
                attachments,
                perBlockUi: perBlockUi.left,
                previousView: previous?.connectedRenderViews.left,
                rainbowLamportIds,
            }),
            right: buildBlockEditorConnectedView({
                documentView: documentViews.right,
                overlayView: overlayViews.right,
                attachments,
                perBlockUi: perBlockUi.right,
                previousView: previous?.connectedRenderViews.right,
                rainbowLamportIds,
            }),
        };
        return {
            demo,
            displayDemo,
            undoStates: {
                left: deriveToolbarUndoState(history, 'left'),
                right: deriveToolbarUndoState(history, 'right'),
            },
            documentViews,
            overlayViews,
            connectedRenderViews,
            liveOverlayInputs,
            perBlockUi,
        };
    };

    const withPerBlockUi = (
        state: EditorStoreState,
        editorId: EditorId,
        nextEditorUi: EditorPerBlockUi,
    ): Pick<EditorStoreState, 'perBlockUi' | 'connectedRenderViews'> => ({
        perBlockUi: {...state.perBlockUi, [editorId]: nextEditorUi},
        connectedRenderViews: {
            ...state.connectedRenderViews,
            [editorId]: buildBlockEditorConnectedView({
                documentView: state.documentViews[editorId],
                overlayView: state.overlayViews[editorId],
                attachments: state.attachments,
                perBlockUi: nextEditorUi,
                previousView: state.connectedRenderViews[editorId],
                rainbowLamportIds: state.rainbowLamportIds,
            }),
        },
    });

    const withAttachments = (
        state: EditorStoreState,
        attachments: AttachmentStore,
    ): Pick<EditorStoreState, 'attachments' | 'connectedRenderViews'> => ({
        attachments,
        connectedRenderViews: {
            left: buildBlockEditorConnectedView({
                documentView: state.documentViews.left,
                overlayView: state.overlayViews.left,
                attachments,
                perBlockUi: state.perBlockUi.left,
                previousView: state.connectedRenderViews.left,
                rainbowLamportIds: state.rainbowLamportIds,
            }),
            right: buildBlockEditorConnectedView({
                documentView: state.documentViews.right,
                overlayView: state.overlayViews.right,
                attachments,
                perBlockUi: state.perBlockUi.right,
                previousView: state.connectedRenderViews.right,
                rainbowLamportIds: state.rainbowLamportIds,
            }),
        },
    });

    const initialHistory = initialHistoryState();
    const initialTransientSelections: Partial<Record<EditorId, RetainedSelectionSet>> = {};
    const initialAttachments: AttachmentStore = new Map();
    const initialRuntime = runtime(
        initialHistory,
        initialTransientSelections,
        undefined,
        undefined,
        undefined,
        initialAttachments,
    );

    const store = createStore<EditorStoreState>()((set, get) => ({
        registry,
        history: initialHistory,
        transientSelections: initialTransientSelections,
        ...initialRuntime,
        attachments: initialAttachments,
        keyPerfSamples: [],
        historyStatus: '',
        undoStatus: {},
        historyResetSignal: 0,
        rainbowLamportIds: false,
        userIds: {
            left: 'ulrich',
            right: 'uwe',
        },
        updateLiveOverlayInputs(editorId, update) {
            set((state) => {
                const current = state.liveOverlayInputs[editorId];
                const next = update(current);
                if (next === current) return state;
                const liveOverlayInputs = {...state.liveOverlayInputs, [editorId]: next};
                const nextOverlay = overlayView(
                    editorId,
                    state.documentViews[editorId],
                    state.displayDemo[editorId].selection,
                    next,
                    state.overlayViews[editorId],
                );
                const nextConnected = buildBlockEditorConnectedView({
                    documentView: state.documentViews[editorId],
                    overlayView: nextOverlay,
                    attachments: state.attachments,
                    perBlockUi: state.perBlockUi[editorId],
                    previousView: state.connectedRenderViews[editorId],
                    rainbowLamportIds: state.rainbowLamportIds,
                });
                return {
                    liveOverlayInputs,
                    overlayViews: {...state.overlayViews, [editorId]: nextOverlay},
                    connectedRenderViews: {
                        ...state.connectedRenderViews,
                        [editorId]: nextConnected,
                    },
                };
            });
        },
        setPollMode(editorId, blockId, mode) {
            set((state) => {
                const editorUi = state.perBlockUi[editorId];
                if ((editorUi.pollModesByBlockId[blockId] ?? 'view') === mode) return state;
                const nextEditorUi = {
                    ...editorUi,
                    pollModesByBlockId: {...editorUi.pollModesByBlockId, [blockId]: mode},
                };
                return withPerBlockUi(state, editorId, nextEditorUi);
            });
        },
        updatePollModesByBlockId(editorId, update) {
            set((state) => {
                const editorUi = state.perBlockUi[editorId];
                const next = update(editorUi.pollModesByBlockId);
                if (next === editorUi.pollModesByBlockId) return state;
                return withPerBlockUi(state, editorId, {...editorUi, pollModesByBlockId: next});
            });
        },
        updateSlideDeckUi(editorId, blockId, update) {
            set((state) => {
                const editorUi = state.perBlockUi[editorId];
                const current = normalizeSlideDeckUi(
                    editorId,
                    blockId,
                    editorUi.slideDeckUiByBlockId[blockId],
                    state.displayDemo,
                );
                const requested = update(current);
                const next = normalizeSlideDeckUi(editorId, blockId, requested, state.displayDemo);
                if (
                    editorUi.slideDeckUiByBlockId[blockId] &&
                    current.mode === next.mode &&
                    current.currentSlideId === next.currentSlideId &&
                    current.fullScreen === next.fullScreen
                ) {
                    return state;
                }
                const nextEditorUi = {
                    ...editorUi,
                    slideDeckUiByBlockId: {...editorUi.slideDeckUiByBlockId, [blockId]: next},
                };
                return withPerBlockUi(state, editorId, nextEditorUi);
            });
        },
        updateSlideDeckUiByBlockId(editorId, update) {
            set((state) => {
                const editorUi = state.perBlockUi[editorId];
                const next = update(editorUi.slideDeckUiByBlockId);
                if (next === editorUi.slideDeckUiByBlockId) return state;
                return withPerBlockUi(state, editorId, {...editorUi, slideDeckUiByBlockId: next});
            });
        },
        setOrphanSlideMode(editorId, blockId, mode) {
            set((state) => {
                const editorUi = state.perBlockUi[editorId];
                if ((editorUi.orphanSlideModesByBlockId[blockId] ?? 'view') === mode) return state;
                const nextEditorUi = {
                    ...editorUi,
                    orphanSlideModesByBlockId: {
                        ...editorUi.orphanSlideModesByBlockId,
                        [blockId]: mode,
                    },
                };
                return withPerBlockUi(state, editorId, nextEditorUi);
            });
        },
        updateOrphanSlideModesByBlockId(editorId, update) {
            set((state) => {
                const editorUi = state.perBlockUi[editorId];
                const next = update(editorUi.orphanSlideModesByBlockId);
                if (next === editorUi.orphanSlideModesByBlockId) return state;
                return withPerBlockUi(state, editorId, {...editorUi, orphanSlideModesByBlockId: next});
            });
        },
        resetEditorUi(editorId) {
            set((state) => {
                const nextInput = initialLiveOverlayInput();
                const liveOverlayInputs = {...state.liveOverlayInputs, [editorId]: nextInput};
                const nextOverlay = overlayView(
                    editorId,
                    state.documentViews[editorId],
                    state.displayDemo[editorId].selection,
                    nextInput,
                    state.overlayViews[editorId],
                );
                const nextPerBlockUi = initialPerBlockUi();
                return {
                    liveOverlayInputs,
                    overlayViews: {
                        ...state.overlayViews,
                        [editorId]: nextOverlay,
                    },
                    connectedRenderViews: {
                        ...state.connectedRenderViews,
                        [editorId]: buildBlockEditorConnectedView({
                            documentView: state.documentViews[editorId],
                            overlayView: nextOverlay,
                            attachments: state.attachments,
                            perBlockUi: nextPerBlockUi,
                            previousView: state.connectedRenderViews[editorId],
                            rainbowLamportIds: state.rainbowLamportIds,
                        }),
                    },
                    perBlockUi: {...state.perBlockUi, [editorId]: nextPerBlockUi},
                };
            });
        },
        runCommand(editorId, command) {
            const current = get();
            const replica = current.displayDemo[editorId];
            const result = command(replica);
            if (!result.ops.length) {
                const transientSelections = {
                    ...current.transientSelections,
                    [editorId]: result.selection,
                };
                set((state) => ({
                    transientSelections,
                    ...runtime(state.history, transientSelections, state),
                }));
                return;
            }

            const commandId = nextReplicaTs(replica);
            set((state) => {
                const action: HistoryAction = {
                    type: 'local-change',
                    editorId,
                    ops: result.ops,
                    selection: result.selection,
                    command: {
                        id: commandId,
                        actor: replica.actor,
                        intent: 'edit',
                        beforeSelection: replica.selection,
                        afterSelection: result.selection,
                        ...(result.commandLabel ? {label: result.commandLabel} : {}),
                        ...(result.pollVote ? {pollVote: result.pollVote} : {}),
                    },
                };
                const nextHistory = appendHistoryAction(state.history, action);
                if (
                    nextHistory.cursor === state.history.cursor + 1 &&
                    nextHistory.actions.length === state.history.actions.length + 1
                ) {
                    replayCache = {
                        actions: nextHistory.actions,
                        cursor: nextHistory.cursor,
                        demo: applyLocalChange(current.displayDemo, {
                            editorId,
                            state: result.state,
                            selection: result.selection,
                            ops: result.ops,
                        }),
                    };
                }
                const transientSelections = {...state.transientSelections};
                delete transientSelections[editorId];
                return {
                    history: nextHistory,
                    transientSelections,
                    ...runtime(nextHistory, transientSelections, state),
                    historyStatus: '',
                    undoStatus: {...state.undoStatus, [editorId]: ''},
                };
            });
        },
        updateCursor(cursor) {
            set((state) => {
                const history = setHistoryCursor(state.history, cursor);
                const transientSelections = {};
                return {
                    history,
                    transientSelections,
                    ...runtime(
                        history,
                        transientSelections,
                        state,
                        initialLiveOverlayInputs(),
                        initialPerBlockUiByEditor(),
                    ),
                    historyResetSignal: state.historyResetSignal + 1,
                    historyStatus: '',
                    undoStatus: {},
                };
            });
        },
        toggleEditorOnline(editorId) {
            set((state) => {
                const history = appendHistoryAction(state.history, {type: 'toggle-online', editorId});
                return {
                    history,
                    ...runtime(history, state.transientSelections, state),
                    historyStatus: '',
                    undoStatus: {...state.undoStatus, [editorId]: ''},
                };
            });
        },
        recordKeystroke(editorId, blockId, event) {
            set((state) => ({
                history: appendHistoryKeystroke(state.history, {
                    editorId,
                    blockId,
                    key: event.key,
                    code: event.code,
                    altKey: event.altKey,
                    ctrlKey: event.ctrlKey,
                    metaKey: event.metaKey,
                    shiftKey: event.shiftKey,
                    repeat: event.repeat,
                }),
            }));
        },
        recordKeyPerfSample(sample) {
            const ms = Number.isFinite(sample.ms) ? Math.max(0, sample.ms) : 0;
            const nextSample: KeyPerfSample = {
                ...sample,
                ms,
                id: nextKeyPerfSampleId++,
            };
            set((state) => ({
                keyPerfSamples: [...state.keyPerfSamples, nextSample].slice(-KEY_PERF_SAMPLE_LIMIT),
            }));
        },
        setRainbowLamportIds(value) {
            set((state) => {
                if (state.rainbowLamportIds === value) return state;
                return {
                    rainbowLamportIds: value,
                    connectedRenderViews: {
                        left: buildBlockEditorConnectedView({
                            documentView: state.documentViews.left,
                            overlayView: state.overlayViews.left,
                            attachments: state.attachments,
                            perBlockUi: state.perBlockUi.left,
                            previousView: state.connectedRenderViews.left,
                            rainbowLamportIds: value,
                        }),
                        right: buildBlockEditorConnectedView({
                            documentView: state.documentViews.right,
                            overlayView: state.overlayViews.right,
                            attachments: state.attachments,
                            perBlockUi: state.perBlockUi.right,
                            previousView: state.connectedRenderViews.right,
                            rainbowLamportIds: value,
                        }),
                    },
                };
            });
        },
        updateUserId(editorId, value) {
            set((state) => ({
                userIds: {...state.userIds, [editorId]: normalizeUserId(value)},
            }));
        },
        exportHistory() {
            const {history, attachments} = get();
            const blob = new Blob([serializeHistory(history, serializeAttachments(attachments))], {
                type: 'application/json',
            });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'block-rich-text-history.json';
            link.click();
            URL.revokeObjectURL(url);
            set({historyStatus: `Exported ${history.actions.length} actions.`});
        },
        async importHistoryFile(file) {
            if (get().history.actions.length && !window.confirm('Replace the current history?')) return;
            const text = await file.text();
            const parsed = parseHistoryExport(text);
            if ('error' in parsed) {
                set({historyStatus: parsed.error});
                return;
            }
            const attachments = deserializeAttachments(parsed.attachments);
            revokeAttachments(get().attachments);
            const transientSelections = {};
            set((state) => ({
                history: parsed.history,
                attachments,
                transientSelections,
                ...runtime(
                    parsed.history,
                    transientSelections,
                    state,
                    initialLiveOverlayInputs(),
                    initialPerBlockUiByEditor(),
                    attachments,
                ),
                historyResetSignal: state.historyResetSignal + 1,
                historyStatus: `Imported ${parsed.history.actions.length} actions and ${parsed.attachments.length} attachments.`,
                undoStatus: {},
            }));
        },
        resetHistory() {
            if (get().history.actions.length && !window.confirm('Reset the current history?')) return;
            revokeAttachments(get().attachments);
            const history = resetHistoryState();
            const transientSelections = {};
            set((state) => {
                const attachments: AttachmentStore = new Map();
                return {
                    history,
                    attachments,
                    transientSelections,
                    ...runtime(
                        history,
                        transientSelections,
                        state,
                        initialLiveOverlayInputs(),
                        initialPerBlockUiByEditor(),
                        attachments,
                    ),
                    historyResetSignal: state.historyResetSignal + 1,
                    historyStatus: '',
                    undoStatus: {},
                };
            });
        },
        async replaceDocumentFromFixture(fixtureId) {
            const fixture = fixtureById(fixtureId);
            if (!fixture) return;
            if (
                get().history.actions.length &&
                !window.confirm('Replace the current document and reset history?')
            ) {
                return;
            }

            const attachments = fixture.attachments ? await fixture.attachments() : new Map();
            revokeAttachments(get().attachments);
            const history: HistoryState = {
                actions: [
                    {
                        type: 'replace-document',
                        document: fixture.document(),
                        fixtureId: fixture.id,
                    },
                ],
                cursor: 1,
                keystrokes: [],
            };
            const transientSelections = {};
            set((state) => ({
                history,
                attachments,
                transientSelections,
                ...runtime(
                    history,
                    transientSelections,
                    state,
                    initialLiveOverlayInputs(),
                    initialPerBlockUiByEditor(),
                    attachments,
                ),
                historyResetSignal: state.historyResetSignal + 1,
                historyStatus: `Loaded fixture: ${fixture.label}.`,
                undoStatus: {},
            }));
        },
        runUndoCommand(editorId, direction) {
            const result =
                direction === 'undo'
                    ? createUndoAction(get().history, editorId)
                    : createRedoAction(get().history, editorId);
            if ('error' in result) {
                set((state) => ({
                    undoStatus: {...state.undoStatus, [editorId]: result.error},
                }));
                return;
            }
            set((state) => {
                const history = appendHistoryAction(state.history, result.action);
                const transientSelections = {...state.transientSelections};
                delete transientSelections[editorId];
                return {
                    history,
                    transientSelections,
                    ...runtime(history, transientSelections, state),
                    undoStatus: {...state.undoStatus, [editorId]: ''},
                    historyStatus: '',
                };
            });
        },
        async createImageAttachment(file) {
            const attachment = await createAttachmentFromFile(file);
            set((state) => {
                const attachments = new Map(state.attachments);
                attachments.set(attachment.id, attachment);
                return withAttachments(state, attachments);
            });
            return attachment;
        },
        mergeSerializedAttachments(serialized) {
            const pastedAttachments = deserializeAttachments(serialized);
            set((state) => {
                const attachments = new Map(state.attachments);
                for (const [id, attachment] of pastedAttachments) attachments.set(id, attachment);
                return withAttachments(state, attachments);
            });
        },
        dispose() {
            revokeAttachments(get().attachments);
        },
    }));

    return store;
};

export {documentFixtures};
