import type {CrdtAppDefinition} from '@umkehr/crdt-app';
import {schemaFingerprintHash} from '@umkehr/crdt-app';

type RegisteredApp = CrdtAppDefinition<unknown>;

export class ServerAppRegistry {
    private readonly definitions = new Map<string, RegisteredApp>();

    constructor(apps: CrdtAppDefinition<any>[] = []) {
        for (const app of apps) this.register(app);
    }

    register<TState>(app: CrdtAppDefinition<TState>) {
        const key = registryKey(app.id, app.schemaVersion, schemaFingerprintHash(app));
        if (this.definitions.has(key)) throw new Error(`Duplicate server app definition: ${key}`);
        this.definitions.set(key, app as RegisteredApp);
    }

    require(appId: string, schemaVersion: number, fingerprintHash: string) {
        const app = this.definitions.get(registryKey(appId, schemaVersion, fingerprintHash));
        if (!app) throw new Error(`No server app definition for ${appId} schema ${schemaVersion} (${fingerprintHash}).`);
        return app;
    }
}

function registryKey(appId: string, schemaVersion: number, fingerprintHash: string) {
    return `${appId}\0${schemaVersion}\0${fingerprintHash}`;
}
