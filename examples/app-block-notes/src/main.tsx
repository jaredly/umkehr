import {createRoot} from 'react-dom/client';
import type {RenderAppShellHeader} from '@umkehr/react-crdt-app';
import {ServerApp} from '@umkehr/react-crdt-architecture-server';
import {registeredBlockNotesApp} from './registration.js';
import '@umkehr/block-editor/defaultBlockEditorPlugins.css';
import './style.css';

const renderHeader: RenderAppShellHeader = (controls = {}) => (
    <header className="standaloneTopBar">
        <strong>Block Notes</strong>
        <span>{controls.statusMessage}</span>
        {controls.documentPicker}
    </header>
);

createRoot(document.getElementById('root')!).render(
    <ServerApp
        app={registeredBlockNotesApp.app}
        runtime={registeredBlockNotesApp.crdt}
        topBar={renderHeader}
    />,
);
