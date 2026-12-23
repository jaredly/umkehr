import type {FractionalIndex} from './types.js';

const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const base = alphabet.length;
const lastDigit = alphabet[base - 1];
const maxCounterWidth = 4;

/**
 * Whether any key sorts strictly between the bounds. Equal bounds leave no room, and neither do a
 * key and that key followed by "0". In particular nothing sorts before "0".
 */
export function hasIndexBetween(before?: FractionalIndex, after?: FractionalIndex) {
    return !after || ((before ?? '') < after && after !== (before ?? '') + alphabet[0]);
}

/**
 * Returns a key strictly between the bounds. If there is none (see `hasIndexBetween`), returns a key
 * after `before`, or after `after` when there is no `before`.
 *
 * Generated keys do not end in "0" unless nothing else fits, so there is room below them.
 */
export function fractionalIndexBetween(
    before?: FractionalIndex,
    after?: FractionalIndex,
): FractionalIndex {
    const a = before ?? '';
    const b = after ?? '';
    if (![...a, ...b].every((digit) => alphabet.includes(digit))) {
        throw new Error('Invalid fractional index.');
    }
    if (!b) return indexAfter(a);
    if (!hasIndexBetween(a, b)) return (a || b) + indexAfter('');

    let shared = 0;
    while (shared < a.length && a[shared] === b[shared]) shared++;
    const prefix = b.slice(0, shared);
    if (shared === a.length) return prefix + indexBefore(b.slice(shared));

    const low = alphabet.indexOf(a[shared]);
    const high = alphabet.indexOf(b[shared]);
    if (high - low > 1) return prefix + alphabet[Math.floor((low + high) / 2)];
    if (!isZeros(b.slice(shared + 1))) return prefix + b[shared];
    return prefix + a[shared] + indexAfter(a.slice(shared + 1));
}

/** Returns `count` ascending keys strictly between the bounds, which must have unlimited room. */
export function fractionalIndicesBetween(
    before: FractionalIndex | undefined,
    after: FractionalIndex | undefined,
    count: number,
): FractionalIndex[] {
    if (count <= 0) return [];
    const middle = fractionalIndexBetween(before, after);
    const left = Math.floor((count - 1) / 2);
    return [
        ...fractionalIndicesBetween(before, middle, left),
        middle,
        ...fractionalIndicesBetween(middle, after, count - 1 - left),
    ];
}

/** Whether any number of keys fits between the bounds. */
export function hasUnlimitedRoom(before?: FractionalIndex, after?: FractionalIndex) {
    const a = before ?? '';
    return !after || (a < after && !(after.startsWith(a) && isZeros(after.slice(a.length))));
}

/**
 * Halves the distance to the last digit, then counts up. The counter gets wider with each leading
 * last digit, so key length grows logarithmically over repeated appends.
 */
function indexAfter(a: string) {
    if (a[0] !== lastDigit) {
        const digit = a ? alphabet.indexOf(a[0]) : -1;
        return alphabet[Math.floor((digit + base) / 2)];
    }
    const lead = leadingCount(a, lastDigit);
    const width = Math.min(lead, maxCounterWidth);
    const next = readCounter(a.slice(lead), width) + 1;
    return a.slice(0, lead) + writeCounter(next % base ? next : next + 1, width);
}

/** The mirror image of `indexAfter`. `b` must not be "0", which nothing sorts before. */
function indexBefore(b: string) {
    if (isZeros(b)) return b.slice(1);
    const lead = leadingCount(b, alphabet[0]);
    if (lead === 0) {
        const digit = alphabet.indexOf(b[0]);
        if (digit > 1) return alphabet[Math.floor(digit / 2)];
        if (!isZeros(b.slice(1))) return b[0];
        return alphabet[0] + lastDigit;
    }
    const width = Math.min(lead, maxCounterWidth);
    const next = readCounter(b.slice(lead), width) - 1;
    if (next === 0) {
        return b.slice(0, lead) + alphabet[0] + lastDigit.repeat(Math.min(lead + 1, maxCounterWidth));
    }
    return b.slice(0, lead) + writeCounter(next % base ? next : next - 1, width);
}

function readCounter(digits: string, width: number) {
    let value = 0;
    for (const digit of digits.slice(0, width).padEnd(width, alphabet[0])) {
        value = value * base + alphabet.indexOf(digit);
    }
    return value;
}

function writeCounter(value: number, width: number) {
    let digits = '';
    for (let i = 0; i < width; i++) {
        digits = alphabet[value % base] + digits;
        value = Math.floor(value / base);
    }
    return digits;
}

function leadingCount(value: string, digit: string) {
    let count = 0;
    while (value[count] === digit) count++;
    return count;
}

function isZeros(value: string) {
    return leadingCount(value, alphabet[0]) === value.length;
}

export function compareStrings(a: string, b: string) {
    return a < b ? -1 : a > b ? 1 : 0;
}
