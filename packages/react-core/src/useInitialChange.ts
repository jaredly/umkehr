import {useEffect, useRef} from 'react';

/**
 * Run `onChange` when a provider is given a different `initial` value.
 *
 * Compares with the previous `initial`, not with the provider's current state: children run their
 * effects before the provider does, so by then the state may already include their updates.
 */
export const useInitialChange = <T>(initial: T, onChange: (initial: T) => void) => {
    const previous = useRef(initial);
    useEffect(() => {
        if (initial === previous.current) return;
        previous.current = initial;
        onChange(initial);
    }, [initial]);
};
