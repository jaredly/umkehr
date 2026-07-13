import {
    IDBCursor,
    IDBCursorWithValue,
    IDBDatabase,
    IDBFactory,
    IDBIndex,
    IDBKeyRange,
    IDBObjectStore,
    IDBOpenDBRequest,
    IDBRequest,
    IDBTransaction,
    IDBVersionChangeEvent,
    indexedDB,
} from 'fake-indexeddb';

export function installFakeIndexedDb() {
    Object.defineProperties(globalThis, {
        indexedDB: {value: indexedDB, configurable: true},
        IDBCursor: {value: IDBCursor, configurable: true},
        IDBCursorWithValue: {value: IDBCursorWithValue, configurable: true},
        IDBDatabase: {value: IDBDatabase, configurable: true},
        IDBFactory: {value: IDBFactory, configurable: true},
        IDBIndex: {value: IDBIndex, configurable: true},
        IDBKeyRange: {value: IDBKeyRange, configurable: true},
        IDBObjectStore: {value: IDBObjectStore, configurable: true},
        IDBOpenDBRequest: {value: IDBOpenDBRequest, configurable: true},
        IDBRequest: {value: IDBRequest, configurable: true},
        IDBTransaction: {value: IDBTransaction, configurable: true},
        IDBVersionChangeEvent: {value: IDBVersionChangeEvent, configurable: true},
    });
}
