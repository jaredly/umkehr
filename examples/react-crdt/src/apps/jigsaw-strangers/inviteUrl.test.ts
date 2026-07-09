import {describe, expect, it} from 'vitest';
import {createInviteUrl, parseInviteUrl} from './inviteUrl';
import {initialRouteFromUrl} from './routes';

describe('jigsaw strangers invite urls', () => {
    it('parses game and peer ids', () => {
        expect(parseInviteUrl('https://example.test/jigsaw-strangers.html?game=game-1&peer=peer-1')).toEqual({
            gameId: 'game-1',
            peerId: 'peer-1',
        });
    });

    it('rejects missing or empty invite fields', () => {
        expect(parseInviteUrl('https://example.test/jigsaw-strangers.html?game=game-1')).toBeNull();
        expect(parseInviteUrl('https://example.test/jigsaw-strangers.html?peer=peer-1')).toBeNull();
        expect(parseInviteUrl('https://example.test/jigsaw-strangers.html?game=&peer=peer-1')).toBeNull();
        expect(parseInviteUrl('https://example.test/jigsaw-strangers.html?game=game-1&peer=')).toBeNull();
    });

    it('builds invite links for the current entry path', () => {
        expect(
            createInviteUrl('https://example.test/jigsaw-strangers.html?app=jigsaw&doc=old#peerjs', {
                gameId: 'game-1',
                peerId: 'peer-1',
            }),
        ).toBe('https://example.test/jigsaw-strangers.html?game=game-1&peer=peer-1');
    });

    it('routes valid invite urls to joining', () => {
        expect(initialRouteFromUrl('https://example.test/jigsaw-strangers.html?game=game-1&peer=peer-1')).toEqual({
            kind: 'joining',
            gameId: 'game-1',
            peerId: 'peer-1',
        });
    });

    it('routes game-only urls to saved game resume', () => {
        expect(initialRouteFromUrl('https://example.test/jigsaw-strangers.html?game=game-1')).toEqual({
            kind: 'resuming',
            gameId: 'game-1',
        });
    });

    it('routes peer-only invite urls to a recoverable error', () => {
        expect(initialRouteFromUrl('https://example.test/jigsaw-strangers.html?peer=peer-1')).toMatchObject({
            kind: 'error',
            recoverTo: 'home',
        });
    });

    it('routes urls without invite params to home', () => {
        expect(initialRouteFromUrl('https://example.test/jigsaw-strangers.html')).toEqual({kind: 'home'});
    });
});
