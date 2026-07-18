import {describe, expect, it} from 'vitest';
import {createInviteUrl, parseInviteUrl} from './inviteUrl';
import {initialRouteFromUrl} from './routes';

describe('jigsaw strangers invite urls', () => {
    it('parses game and peer ids', () => {
        expect(parseInviteUrl('https://example.test/?game=game-1&peer=peer-1')).toEqual({
            gameId: 'game-1',
            peerId: 'peer-1',
        });
    });

    it('rejects missing or empty invite fields', () => {
        expect(parseInviteUrl('https://example.test/?game=game-1')).toBeNull();
        expect(parseInviteUrl('https://example.test/?peer=peer-1')).toBeNull();
        expect(parseInviteUrl('https://example.test/?game=&peer=peer-1')).toBeNull();
        expect(parseInviteUrl('https://example.test/?game=game-1&peer=')).toBeNull();
    });

    it('builds invite links for the current entry path', () => {
        expect(
            createInviteUrl('https://example.test/?app=jigsaw&doc=old#peerjs', {
                gameId: 'game-1',
                peerId: 'peer-1',
            }),
        ).toBe('https://example.test/?game=game-1&peer=peer-1');
    });

    it('routes valid invite urls to joining', () => {
        expect(initialRouteFromUrl('https://example.test/?game=game-1&peer=peer-1')).toEqual({
            kind: 'joining',
            gameId: 'game-1',
            peerId: 'peer-1',
        });
    });

    it('routes valid persisted capabilities separately from PeerJS invites', () => {
        const token = 'a'.repeat(43);
        expect(
            initialRouteFromUrl(
                `https://example.test/?game=019c1234-1234-7123-8123-123456789abc&invite=${token}`,
            ),
        ).toEqual({
            kind: 'joining-persisted',
            gameId: '019c1234-1234-7123-8123-123456789abc',
            inviteToken: token,
        });
    });

    it('rejects malformed persisted capabilities instead of treating them as saved games', () => {
        expect(initialRouteFromUrl('https://example.test/?game=game-1&invite=short')).toMatchObject(
            {
                kind: 'error',
                recoverTo: 'home',
            },
        );
    });

    it('routes game-only urls to saved game resume', () => {
        expect(initialRouteFromUrl('https://example.test/?game=game-1')).toEqual({
            kind: 'resuming',
            gameId: 'game-1',
        });
    });

    it('routes peer-only invite urls to a recoverable error', () => {
        expect(initialRouteFromUrl('https://example.test/?peer=peer-1')).toMatchObject({
            kind: 'error',
            recoverTo: 'home',
        });
    });

    it('routes urls without invite params to home', () => {
        expect(initialRouteFromUrl('https://example.test/')).toEqual({kind: 'home'});
    });
});
