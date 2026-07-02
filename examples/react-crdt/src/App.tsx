import {
    apps,
    defaultAppRouteId,
    registeredAppForId,
    routeIdForRegisteredApp,
} from './lib/appRegistry';
import {LocalSimulatorApp} from './lib/local/LocalSimulatorApp';
import {LocalFirstApp} from './lib/local-first/LocalFirstApp';
import {PeerJsApp} from './lib/peerjs/PeerJsApp';
import {ServerApp} from './lib/server/ServerApp';
import {SoloApp} from './lib/solo/SoloApp';
import {DemoTopBar, type DemoTopBarProps} from './lib/chrome/DemoTopBar';
import './style.css';
import {useUrlSelection, type AppMode} from './lib/useUrlSelection';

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

    const topBar = {
        apps,
        activeAppId: routeId,
        setAppId,
        mode,
        setMode,
    };

    if (isUnsupportedMode(registered, mode)) {
        return <UnsupportedModePage topBar={topBar} appTitle={app.title} mode={mode} />;
    }

    return mode === 'solo' ? (
        <SoloApp key={routeId} app={app as any} runtime={history as any} topBar={topBar} />
    ) : mode === 'local-first' ? (
        <LocalFirstApp
            key={routeId}
            app={app as any}
            runtime={crdt as any}
            schemaConfig={localFirstSchemaConfig as any}
            topBar={topBar}
        />
    ) : mode === 'server' ? (
        <ServerApp
            key={routeId}
            app={app as any}
            runtime={crdt as any}
            schemaConfig={serverSchemaConfig as any}
            oldPendingChangesPolicy={serverOldPendingChangesPolicy}
            topBar={topBar}
        />
    ) : mode === 'peerjs' ? (
        <PeerJsApp key={routeId} app={app as any} runtime={crdt as any} topBar={topBar} />
    ) : (
        <LocalSimulatorApp key={routeId} app={app as any} runtime={crdt as any} topBar={topBar} />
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
