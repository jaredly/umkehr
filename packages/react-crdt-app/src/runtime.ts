import {
    type ApplyTiming,
    type DraftPatch,
    type History,
    type LeafBuilderExtensionAny,
    type MaybeNested,
    type PatchBuilder,
    type PatchBuilderInternal,
} from '@umkehr/core';
import type {
    CrdtMeta,
    CrdtLocalHistory,
    CrdtDocument,
    CrdtPathSegment,
} from '@umkehr/crdt';
import type {Context} from '@umkehr/react';
import type {
    EphemeralMessage,
    EphemeralQuery,
    EphemeralRecord,
    SyncedTransport,
} from '@umkehr/react-crdt';
import type {StatusStore} from '@umkehr/core';
import type {ReactElement} from 'react';
import type {AppDefinition} from './definition.js';

export type GridSlot = 'left' | 'right';

export type AppEditorBase<
    TState,
    Tag extends string = 'type',
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
> = {
    latest(): TState;
    clearPreview(): void;
    canUndo(): boolean;
    canRedo(): boolean;
    undo(): void;
    redo(): void;
    $: PatchBuilder<TState, Tag, void, Context, Extensions>;
    dispatch(
        v: MaybeNested<DraftPatch<TState, Tag, Context, Extensions>>,
        when?: ApplyTiming,
    ): void;
};

export type AppEphemeralContext<EphemeralData = never> = {
    publishEphemeral(messages: EphemeralMessage<EphemeralData>[]): void;
    useEphemeral(query?: EphemeralQuery): EphemeralRecord<EphemeralData>[];
};

export type AppEditorContext<
    TState,
    Tag extends string = 'type',
    EphemeralData = never,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
> = AppEditorBase<TState, Tag, Extensions> & AppEphemeralContext<EphemeralData>;

export type CrdtEditorContext<
    TState,
    Tag extends string = 'type',
    EphemeralData = never,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
> = AppEditorContext<TState, Tag, EphemeralData, Extensions> & {
    previewHistory(history: CrdtLocalHistory<TState> | null): void;
    replaceRemoteDocument(document: CrdtDocument<TState>): void;
    useLocalHistory(): CrdtLocalHistory<TState>;
    useCrdtPath<Current>(
        node: PatchBuilderInternal<unknown, Current, Tag, unknown, Context, Extensions>,
    ): CrdtPathSegment[];
    useCrdtMeta<Current>(
        node: PatchBuilderInternal<unknown, Current, Tag, unknown, Context, Extensions>,
    ): CrdtMeta | undefined;
};

export type HistoryEditorContext<TState, TAnnotations = never> = Omit<
    AppEditorBase<TState>,
    'dispatch'
> & {
    getHistory(): History<TState, TAnnotations>;
    dispatch(
        v:
            | {op: 'undo' | 'redo'}
            | {op: 'jump'; id: string}
            | MaybeNested<DraftPatch<TState, 'type', Context>>,
        when?: ApplyTiming,
    ): void;
    useHistory(): History<TState, TAnnotations>;
    previewJump(id: string): void;
};

export type AppPanelProps<
    TState,
    EphemeralData = never,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
> = {
    editor: AppEditorContext<TState, 'type', EphemeralData, Extensions>;
    actor: string;
    title: string;
    gridSlot?: GridSlot | 'full';
    readOnly?: boolean;
    localUiStorageKey?: string;
    setPresenceSelection?(elementId: string | null): void;
};

export type SyncedProvider<TState> = (props: {
    children: ReactElement;
    initial: CrdtLocalHistory<TState>;
    transport: SyncedTransport;
    save?(history: CrdtLocalHistory<TState>): void;
    statuses?: StatusStore;
}) => ReactElement;

export type HistoryProvider<TState, TAnnotations> = (props: {
    children: ReactElement;
    initial: History<TState, TAnnotations>;
    save?(history: History<TState, TAnnotations>): void;
}) => ReactElement;




export type CrdtRuntime<
    TState,
    EphemeralData = never,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
> = {
    docId: string;
    Provider: SyncedProvider<TState>;
    useEditorContext(): CrdtEditorContext<TState, 'type', EphemeralData, Extensions>;
};

export type HistoryRuntime<TState, TAnnotations = never> = {
    Provider: HistoryProvider<TState, TAnnotations>;
    useEditorContext(): HistoryEditorContext<TState, TAnnotations>;
};

export type AppModeId = 'solo' | 'local' | 'peerjs' | 'local-first' | 'server';

export type RegisteredApp<
    TState,
    TAnnotations = never,
    EphemeralData = never,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
> = {
    routeId?: string;
    app: AppDefinition<TState, EphemeralData, Extensions>;
    crdt: CrdtRuntime<TState, EphemeralData, Extensions>;
    history: HistoryRuntime<TState, TAnnotations>;
    unsupportedModes?: readonly AppModeId[];
};












export function withDisabledEphemeral<TEditor, EphemeralData>(
    editor: TEditor,
): TEditor & AppEphemeralContext<EphemeralData> {
    return {
        ...editor,
        publishEphemeral() {},
        useEphemeral() {
            return [];
        },
    };
}
