import {describe, expect, it} from 'bun:test';
import {defaultLobbyConfig, loadLobbyConfigFromEnvValue, loadLobbyConfigFromJson, parseLobbyConfig} from './config';

describe('lobby config', () => {
    it('parses the default jigsaw kind', () => {
        expect(parseLobbyConfig(defaultLobbyConfig)).toEqual(defaultLobbyConfig);
    });

    it('loads config from JSON', () => {
        expect(loadLobbyConfigFromJson(JSON.stringify(defaultLobbyConfig))).toEqual(defaultLobbyConfig);
    });

    it('loads config from env values', () => {
        expect(loadLobbyConfigFromEnvValue(undefined)).toEqual(defaultLobbyConfig);
        expect(loadLobbyConfigFromEnvValue(JSON.stringify(defaultLobbyConfig))).toEqual(defaultLobbyConfig);
        expect(loadLobbyConfigFromEnvValue(defaultLobbyConfig)).toEqual(defaultLobbyConfig);
    });

    it('rejects invalid kind ids, titles, join URLs, and limits', () => {
        expect(() => parseLobbyConfig({kinds: {'bad kind': validKind()}})).toThrow('must be a short id');
        expect(() => parseLobbyConfig({kinds: {test: {...validKind(), title: ''}}})).toThrow('title');
        expect(() => parseLobbyConfig({kinds: {test: {...validKind(), joinUrlPattern: 'https://example.test/join'}}})).toThrow('{id}');
        expect(() => parseLobbyConfig({kinds: {test: {...validKind(), joinUrlPattern: 'not-a-url/{id}'}}})).toThrow('absolute URL');
        expect(() => parseLobbyConfig({kinds: {test: {...validKind(), maxPlayers: 0}}})).toThrow('maxPlayers');
    });
});

function validKind() {
    return {
        title: 'Test Game',
        joinUrlPattern: 'https://example.test/join/{id}',
        maxPlayers: 4,
        joinWindowMs: 60000,
        peerHeartbeatTtlMs: 60000,
        emptyArchiveMs: 120000,
        retentionMs: 1800000,
    };
}
