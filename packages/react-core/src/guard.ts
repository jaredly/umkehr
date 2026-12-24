import {makeContextForPath as makeCoreContextForPath, type Context} from '@umkehr/core';

/** Report an uncaught error without interrupting the caller, falling back the way React does. */
const reportError = (error: unknown) => {
    if (typeof globalThis.reportError === 'function') {
        globalThis.reportError(error);
        return;
    }
    if (typeof window === 'object' && typeof window.ErrorEvent === 'function') {
        const event = new window.ErrorEvent('error', {
            bubbles: true,
            cancelable: true,
            message: error instanceof Error ? error.message : String(error),
            error,
        });
        if (window.dispatchEvent(event)) console.error(error);
        return;
    }
    queueMicrotask(() => {
        throw error;
    });
};

/** A throwing listener must not stop other listeners, or the update that notified it. */
export const guardListener = (f: () => void) => () => {
    try {
        f();
    } catch (error) {
        reportError(error);
    }
};

/** Run every step even if one throws, then rethrow the first error and report any others. */
export const runAll = (...steps: (() => void)[]) => {
    const errors: unknown[] = [];
    for (const step of steps) {
        try {
            step();
        } catch (error) {
            errors.push(error);
        }
    }
    if (!errors.length) return;
    errors.slice(1).forEach(reportError);
    throw errors[0];
};

export const makeContextForPath = (
    ...args: Parameters<typeof makeCoreContextForPath>
): Context => {
    const context = makeCoreContextForPath(...args);
    return {
        ...context,
        listenToPath: (path, f) => context.listenToPath(path, guardListener(f)),
    };
};
