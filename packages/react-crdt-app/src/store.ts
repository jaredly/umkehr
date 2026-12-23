import {useSyncExternalStore} from 'react';
import type {ExternalStore} from '@umkehr/crdt-app';



export function useStore<T>(store: ExternalStore<T>): T {
    return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
