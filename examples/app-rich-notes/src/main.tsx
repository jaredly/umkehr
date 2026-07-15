import {createRoot} from 'react-dom/client';
import type {RenderAppShellHeader} from '@umkehr/react-crdt-app';
import {ServerApp} from '@umkehr/react-crdt-architecture-server';
import {registeredRichNotesApp} from './registration.js';
import './style.css';

const renderHeader: RenderAppShellHeader = (controls = {}) => (
    <header className="standaloneTopBar">
        <strong>Rich Notes</strong>
        <span>{controls.statusMessage}</span>
        {controls.documentPicker}
    </header>
);

createRoot(document.getElementById('root')!).render(
    <ServerApp
        app={registeredRichNotesApp.app}
        runtime={registeredRichNotesApp.crdt}
        topBar={renderHeader}
    />,
);
