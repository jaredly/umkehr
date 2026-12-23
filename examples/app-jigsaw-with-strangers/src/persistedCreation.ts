import type {JigsawGameSettings, JigsawGameSession} from './types';
import {createJigsawGameSession} from './privateGame';
import {saveJigsawGameSession} from './privateGamePersistence';
import {PersistedGameClient} from './persistedGameClient';
import {
    clearPersistedCreation,
    savePersistedCreation,
    savePersistedSnapshot,
    storePersistedCapability,
} from './persistedLocalState';

export async function createPersistedJigsawGame(input: {
    settings: JigsawGameSettings;
    imageSource: 'stock' | 'catalog';
    catalogImageId?: string;
    client?: PersistedGameClient;
    clientRequestId?: string;
}): Promise<{session: JigsawGameSession; inviteToken: string}> {
    const client = input.client ?? new PersistedGameClient();
    const clientRequestId = input.clientRequestId ?? crypto.randomUUID();
    const draft = createJigsawGameSession(input.settings, {
        visibility: 'private',
        transport: 'persisted',
    });
    await savePersistedCreation(client.baseUrl, clientRequestId, {
        title: draft.title,
        imageSource: input.imageSource,
        ...(input.catalogImageId ? {catalogImageId: input.catalogImageId} : {}),
    });
    const reservation = await client.reserveGame({
        title: draft.title,
        imageSource: input.imageSource,
        ...(input.catalogImageId ? {catalogImageId: input.catalogImageId} : {}),
        clientRequestId,
    });
    if (!reservation.creationToken)
        throw new Error('The server did not return a resumable creation token.');
    const session = createJigsawGameSession(input.settings, {
        gameId: reservation.game.gameId,
        visibility: 'private',
        transport: 'persisted',
    });
    await client.finalizeGame(session.gameId, {
        creationToken: reservation.creationToken,
        document: session.history.doc,
        artifacts: session.artifacts,
    });
    const {invite} = await client.createInvite(session.gameId);
    await Promise.all([
        storePersistedCapability(client.baseUrl, session.gameId, invite.token),
        savePersistedSnapshot(client.baseUrl, session.gameId, session.history.doc),
        saveJigsawGameSession(session),
        clearPersistedCreation(client.baseUrl, clientRequestId),
    ]);
    return {session, inviteToken: invite.token};
}
