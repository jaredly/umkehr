import {apps, defaultAppRouteId, registeredAppForId} from './lib/appRegistry';
import {routeIdForRegisteredApp} from '@umkehr/react-crdt-app';
import {LocalSimulatorApp} from '@umkehr/react-crdt-architecture-local';
import {LocalFirstApp} from '@umkehr/react-crdt-architecture-local-first';
import {PeerJsApp} from '@umkehr/react-crdt-architecture-peerjs';
import {ServerApp} from '@umkehr/react-crdt-architecture-server';
import {SoloApp} from '@umkehr/react-crdt-architecture-solo';
import {DemoTopBar, type DemoTopBarProps} from './lib/chrome/DemoTopBar';
import type {AppShellControls} from '@umkehr/react-crdt-app';
import '@umkehr/react-crdt-app/styles.css';
import {useUrlSelection, type AppMode} from './lib/useUrlSelection';
import {demoSeedService} from './lib/seed/service';

export function App() {
    const [{mode, appId}, setMode, setAppId] = useUrlSelection(defaultAppRouteId);
    const registered = registeredAppForId(appId);
    const {app, crdt, history, serverSchemaConfig} = registered;
    const localFirstSchemaConfig =
        'localFirstSchemaConfig' in registered ? registered.localFirstSchemaConfig : undefined;
    const serverOldPendingChangesPolicy =
        'serverOldPendingChangesPolicy' in registered
            ? registered.serverOldPendingChangesPolicy
            : undefined;
    const routeId = routeIdForRegisteredApp(registered);

    const topBarProps = {
        apps,
        activeAppId: routeId,
        setAppId,
        mode,
        setMode,
    };
    const renderTopBar = (controls?: AppShellControls) => (
        <DemoTopBar {...topBarProps} controls={controls} />
    );

    if (isUnsupportedMode(registered, mode)) {
        return <UnsupportedModePage topBar={topBarProps} appTitle={app.title} mode={mode} />;
    }

    return mode === 'solo' ? (
        <SoloApp
            key={routeId}
            app={app as any}
            runtime={history as any}
            topBar={renderTopBar}
            seeds={demoSeedService}
        />
    ) : mode === 'local-first' ? (
        <LocalFirstApp
            key={routeId}
            app={app as any}
            runtime={crdt as any}
            schemaConfig={localFirstSchemaConfig as any}
            topBar={renderTopBar}
            seeds={demoSeedService}
        />
    ) : mode === 'server' ? (
        <ServerApp
            key={routeId}
            app={app as any}
            runtime={crdt as any}
            schemaConfig={serverSchemaConfig as any}
            oldPendingChangesPolicy={serverOldPendingChangesPolicy}
            topBar={renderTopBar}
            seeds={demoSeedService}
        />
    ) : mode === 'peerjs' ? (
        <PeerJsApp
            key={routeId}
            app={app as any}
            runtime={crdt as any}
            topBar={renderTopBar}
            seeds={demoSeedService}
        />
    ) : (
        <LocalSimulatorApp
            key={routeId}
            app={app as any}
            runtime={crdt as any}
            topBar={renderTopBar}
            seeds={demoSeedService}
        />
    );
}

function isUnsupportedMode(
    registered: object,
    mode: AppMode,
) {
    return (
        'unsupportedModes' in registered &&
        Array.isArray(registered.unsupportedModes) &&
        registered.unsupportedModes.includes(mode)
    );
}

function UnsupportedModePage({
    topBar,
    appTitle,
    mode,
}: {
    topBar: DemoTopBarProps;
    appTitle: string;
    mode: AppMode;
}) {
    return (
        <>
            <DemoTopBar {...topBar} />
            <main className="soloShell">
                <section className="waitingPanel" data-testid="unsupported-mode-panel">
                    <h1>{appTitle} is unavailable in {modeLabel(mode)}</h1>
                    <p>
                        This app relies on CRDT metadata for game logic. Choose a CRDT-backed
                        architecture to continue.
                    </p>
                </section>
            </main>
        </>
    );
}

function modeLabel(mode: AppMode) {
    switch (mode) {
        case 'solo':
            return 'Solo';
        case 'local':
            return 'Local';
        case 'peerjs':
            return 'PeerJS';
        case 'local-first':
            return 'Local-first';
        case 'server':
            return 'Server';
    }
}
