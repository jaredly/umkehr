import type {LeafBuilderExtensionAny} from '@umkehr/core';
import type {ReactElement} from 'react';
import type {
    CrdtAppDefinition,
    DocumentInitParams,
} from '@umkehr/crdt-app';
import type {AppPanelProps} from './runtime.js';

export type DocumentInitRenderer<
    TInit extends DocumentInitParams = DocumentInitParams,
> = (props: {value: TInit; onChange(value: TInit): void}) => ReactElement;

export type AppDefinition<
    TState,
    EphemeralData = never,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
> = CrdtAppDefinition<TState, Extensions> & {
    renderDocumentInitFields?: DocumentInitRenderer<any>;
    renderPanel(props: AppPanelProps<TState, EphemeralData, Extensions>): ReactElement;
};
