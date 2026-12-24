import {createPublicLobbyClient} from './publicLobbyClient';
import type {PublicLobbyClient} from './publicLobbyTypes';

let publicLobbyClientForTests: PublicLobbyClient | null = null;

export function setPublicLobbyClientForTests(client: PublicLobbyClient | null) {
    publicLobbyClientForTests = client;
}

export function publicLobbyClient() {
    return publicLobbyClientForTests ?? createPublicLobbyClient();
}
