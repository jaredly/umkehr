import {describe, expect, it} from 'vitest';
import {resolveRegisteredApp, routeIdForRegisteredApp} from './registration';

const entries = [
    {app: {id: 'todos'}},
    {routeId: 'todos@1', app: {id: 'todos'}},
] as const;

describe('app registration routes', () => {
    it('uses route ids when present and app ids as the fallback', () => {
        expect(routeIdForRegisteredApp(entries[0])).toBe('todos');
        expect(routeIdForRegisteredApp(entries[1])).toBe('todos@1');
        expect(resolveRegisteredApp(entries, 'todos@1')).toBe(entries[1]);
        expect(resolveRegisteredApp(entries, 'missing')).toBe(entries[0]);
    });
});
