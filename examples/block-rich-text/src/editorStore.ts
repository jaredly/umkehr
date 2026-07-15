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
type EditorBaselineOverlayViews = Record<EditorId, EditorOverlayView>;

const EMPTY_PENDING_INLINE_MARKS: PendingInlineMarks = {};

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
    baselineOverlayViews: EditorBaselineOverlayViews;
    attachments: AttachmentStore;
    keyPerfSamples: KeyPerfSample[];
    historyStatus: string;
    undoStatus: Partial<Record<EditorId, string>>;
    historyResetSignal: number;
    rainbowLamportIds: boolean;
    userIds: Record<EditorId, string>;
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
        previous?: Pick<EditorStoreState, 'documentViews' | 'baselineOverlayViews'>,
    ): Pick<
        EditorStoreState,
        'demo' | 'displayDemo' | 'undoStates' | 'documentViews' | 'baselineOverlayViews'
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
        const baselineOverlayViews: EditorBaselineOverlayViews = {
            left: buildEditorOverlayView({
                documentView: documentViews.left,
                selection: displayDemo.left.selection,
                previousView: previous?.baselineOverlayViews.left,
                dragSelection: null,
                activeAnnotationBodySelection: null,
                floatingDestinationEnabled,
                pendingInlineMarks: EMPTY_PENDING_INLINE_MARKS,
                activeInlineMarkTypes,
                hasFocus: false,
                isExtendingSelection: false,
            }),
            right: buildEditorOverlayView({
                documentView: documentViews.right,
                selection: displayDemo.right.selection,
                previousView: previous?.baselineOverlayViews.right,
                dragSelection: null,
                activeAnnotationBodySelection: null,
                floatingDestinationEnabled,
                pendingInlineMarks: EMPTY_PENDING_INLINE_MARKS,
                activeInlineMarkTypes,
                hasFocus: false,
                isExtendingSelection: false,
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
            baselineOverlayViews,
        };
    };

    const initialHistory = initialHistoryState();
    const initialTransientSelections: Partial<Record<EditorId, RetainedSelectionSet>> = {};
    const initialRuntime = runtime(initialHistory, initialTransientSelections);

    const store = createStore<EditorStoreState>()((set, get) => ({
        registry,
        history: initialHistory,
        transientSelections: initialTransientSelections,
        ...initialRuntime,
        attachments: new Map(),
        keyPerfSamples: [],
        historyStatus: '',
        undoStatus: {},
        historyResetSignal: 0,
        rainbowLamportIds: false,
        userIds: {
            left: 'ulrich',
            right: 'uwe',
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
                    ...runtime(history, transientSelections, state),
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
            set({rainbowLamportIds: value});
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
                ...runtime(parsed.history, transientSelections, state),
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
            set((state) => ({
                history,
                attachments: new Map(),
                transientSelections,
                ...runtime(history, transientSelections, state),
                historyResetSignal: state.historyResetSignal + 1,
                historyStatus: '',
                undoStatus: {},
            }));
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
                ...runtime(history, transientSelections, state),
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
                return {attachments};
            });
            return attachment;
        },
        mergeSerializedAttachments(serialized) {
            const pastedAttachments = deserializeAttachments(serialized);
            set((state) => {
                const attachments = new Map(state.attachments);
                for (const [id, attachment] of pastedAttachments) attachments.set(id, attachment);
                return {attachments};
            });
        },
        dispose() {
            revokeAttachments(get().attachments);
        },
    }));

    return store;
};

export {documentFixtures};
