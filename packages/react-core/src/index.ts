import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {deepEqual as equal} from '@umkehr/core';
import {getExtra, getPath} from '@umkehr/core';
import {type EqualFn} from '@umkehr/core';
import {type PatchBuilderInternal} from '@umkehr/core';
import {useLatest} from './useLatest.js';
import type {Context} from '@umkehr/core';
import type {LeafBuilderExtensionAny} from '@umkehr/core';
import type {Status, StatusQuery, StatusStore} from '@umkehr/core';

export {useLatest} from './useLatest.js';
export {useInitialChange} from './useInitialChange.js';
export {guardListener, makeContextForPath, runAll} from './guard.js';

export {
    addPathListener,
    cancelScheduledTask,
    changedPaths,
    clearPreviewState,
    collectAllPathListeners,
    makePathListenerNode,
    notifyAllPaths,
    notifyPaths,
    recordPreviewPaths,
    removePathListener,
    replacePreviewState,
    scheduleTask,
    segmentKey,
    type Context,
    type PathListener,
    type PathListenerNode,
    type PreviewContextBase,
    type ScheduledTask,
} from '@umkehr/core';

export const useResettingState = <T>(f: () => T, r: unknown[]) => {
    const [_t, setT] = useState(0);
    const v = useMemo(() => ({current: f(), stale: false}), r);
    if (v.stale) {
        v.current = f();
        v.stale = false;
    }
    const setV = useCallback(
        (nv: T) => {
            if (!equal(v.current, nv)) {
                v.current = nv;
                setT((t) => t + 1);
            }
        },
        [v],
    );
    /** Recompute the value on the next render, where a throw reaches React. */
    const invalidate = useCallback(() => {
        v.stale = true;
        setT((t) => t + 1);
    }, [v]);
    return [v.current, setV, invalidate] as const;
};

export function useValue<
    Current,
    Return,
    Tag extends PropertyKey,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
>(
    node: PatchBuilderInternal<unknown, Current, Tag, unknown, Context, Extensions>,
    mod: (v: Current) => Return,
    exact?: boolean,
    equalFn?: EqualFn,
): Return;
export function useValue<
    Current,
    Tag extends PropertyKey,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
>(node: PatchBuilderInternal<unknown, Current, Tag, unknown, Context, Extensions>): Current;
export function useValue<
    Current,
    Return,
    Tag extends PropertyKey,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
>(
    node: PatchBuilderInternal<unknown, Current, Tag, unknown, Context, Extensions>,
    mod: (v: Current) => Return = (v) => v as any,
    exact = true,
    equalFn: EqualFn = equal,
) {
    const path = getPath(node);
    const extra = getExtra(node);
    // What we last read at the path, before `mod`.
    const seen = useRef<unknown>(undefined);
    const read = (mod: (v: Current) => Return) => {
        const current = extra.getForPath<Current>(path);
        seen.current = current;
        return mod(current);
    };
    const [v, setV, invalidate] = useResettingState(() => read(mod), [path]);
    const lv = useLatest(v);
    const lmod = useLatest(mod);
    useEffect(() => {
        const update = () => {
            let nw: Return;
            try {
                nw = read(lmod.current);
            } catch {
                // The path may be gone because our parent is about to unmount us. If it
                // doesn't, the read throws again during render.
                invalidate();
                return;
            }
            if (exact ? !equalFn(lv.current, nw) : lv.current !== nw) {
                lv.current = nw;
                setV(nw);
            }
        };
        const changed = () => {
            try {
                return !Object.is(extra.getForPath(path), seen.current);
            } catch {
                return true;
            }
        };
        const unsubscribe = extra.listenToPath(path, update);
        // The value may have changed between rendering and subscribing, for example in the effect
        // of a component that mounted with us. Compare what was read and not what `mod` returned,
        // because `mod` may return something new every time.
        if (changed()) update();
        return unsubscribe;
    }, [extra, path, lv, lmod, exact, equalFn, setV, invalidate]);
    return v;
}

export function useStatusesFromStore<
    Current,
    Tag extends PropertyKey,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
>(
    node: PatchBuilderInternal<unknown, Current, Tag, unknown, Context, Extensions>,
    store: StatusStore,
    query?: StatusQuery,
): Status[] {
    const path = getPath(node);
    const [statuses, setStatuses] = useState(() => store.get(path, query));
    const latestStatuses = useLatest(statuses);
    useEffect(() => {
        const current = store.get(path, query);
        if (!equal(latestStatuses.current, current)) {
            latestStatuses.current = current;
            setStatuses(current);
        }
        return store.subscribe(path, query, (next) => {
            if (!equal(latestStatuses.current, next)) {
                latestStatuses.current = next;
                setStatuses(next);
            }
        });
    }, [store, path, query, latestStatuses]);
    return statuses;
}

export function useStatuses<
    Current,
    Tag extends PropertyKey,
    Extensions extends readonly LeafBuilderExtensionAny[] = [],
>(
    node: PatchBuilderInternal<unknown, Current, Tag, unknown, Context, Extensions>,
    query?: StatusQuery,
): Status[] {
    const extra = getExtra(node);
    const store = extra.getStatusStore?.();
    if (!store) {
        throw new Error(`useStatuses requires a status store in the patch builder context.`);
    }
    return useStatusesFromStore(node, store, query);
}
