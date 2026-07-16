import '@umkehr/integration-tests/test-dom';

import {renderHook} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {useStableEvent} from './editorInternals';

describe('useStableEvent', () => {
    it('keeps its identity while invoking the latest implementation', () => {
        const first = vi.fn((value: number) => `first:${value}`);
        const second = vi.fn((value: number) => `second:${value}`);
        const hook = renderHook(({handler}) => useStableEvent(handler), {
            initialProps: {handler: first},
        });
        const stable = hook.result.current;

        expect(stable(1)).toBe('first:1');
        hook.rerender({handler: second});

        expect(hook.result.current).toBe(stable);
        expect(stable(2)).toBe('second:2');
        expect(first).toHaveBeenCalledOnce();
        expect(second).toHaveBeenCalledOnce();
    });
});
