import {createRoot} from 'react-dom/client';
import type {RenderAppShellHeader} from '@umkehr/react-crdt-app';
import {ServerApp} from '@umkehr/react-crdt-architecture-server';
import {registeredWhiteboardApp} from './registration.js';
import './style.css';

const renderHeader: RenderAppShellHeader = (controls = {}) => (
    <header className="standaloneTopBar">
        <strong>Whiteboard</strong>
        <span>{controls.statusMessage}</span>
        {controls.documentPicker}
    </header>
);

createRoot(document.getElementById('root')!).render(
    <ServerApp
        app={registeredWhiteboardApp.app}
        runtime={registeredWhiteboardApp.crdt}
        topBar={renderHeader}
    />,
);
