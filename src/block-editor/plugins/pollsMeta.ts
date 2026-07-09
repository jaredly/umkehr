import type {HLC} from '../../block-crdt/types.js';

export type PollChoiceMode = 'single' | 'multiple';
export type PollDisplayMode = 'inline' | 'list';
export type PollRatingPresentation = 'numbers' | 'stars';
export type PollKind = 'rating' | 'children' | 'matrix' | 'long';

export type PollVote =
    | {type: 'single'; optionId: string; ts: HLC; deleted?: boolean}
    | {type: 'multiple'; optionIds: string[]; ts: HLC; deleted?: boolean}
    | {type: 'matrix'; answers: Record<string, string | string[]>; ts: HLC; deleted?: boolean}
    | {type: 'long'; text: string; ts: HLC; deleted?: boolean};

export type PollMeta = {
    type: 'poll';
    kind: PollKind;
    allowChange: boolean;
    choiceMode?: PollChoiceMode;
    displayMode?: PollDisplayMode;
    ratingPresentation?: PollRatingPresentation;
    max?: number;
    votes: Record<string, PollVote>;
    ts: HLC;
};

export const defaultRatingPollMeta = (ts: HLC): PollMeta => ({
    type: 'poll',
    kind: 'rating',
    allowChange: true,
    max: 5,
    votes: {},
    ts,
});

export const isPollMeta = (value: unknown): value is PollMeta => {
    if (!isRecord(value) || value.type !== 'poll' || typeof value.ts !== 'string') return false;
    if (
        value.kind !== 'rating' &&
        value.kind !== 'children' &&
        value.kind !== 'matrix' &&
        value.kind !== 'long'
    ) {
        return false;
    }
    if (typeof value.allowChange !== 'boolean') return false;
    if (value.choiceMode !== undefined && value.choiceMode !== 'single' && value.choiceMode !== 'multiple') {
        return false;
    }
    if (value.displayMode !== undefined && value.displayMode !== 'inline' && value.displayMode !== 'list') {
        return false;
    }
    if (
        value.ratingPresentation !== undefined &&
        value.ratingPresentation !== 'numbers' &&
        value.ratingPresentation !== 'stars'
    ) {
        return false;
    }
    if (value.max !== undefined && !Number.isInteger(value.max)) return false;
    if (!isRecord(value.votes)) return false;
    return Object.values(value.votes).every(isPollVote);
};

export const isPollVote = (value: unknown): value is PollVote => {
    if (!isRecord(value) || typeof value.ts !== 'string') return false;
    if (value.deleted !== undefined && typeof value.deleted !== 'boolean') return false;
    switch (value.type) {
        case 'single':
            return typeof value.optionId === 'string';
        case 'multiple':
            return Array.isArray(value.optionIds) && value.optionIds.every((item) => typeof item === 'string');
        case 'matrix':
            return (
                isRecord(value.answers) &&
                Object.values(value.answers).every(
                    (answer) =>
                        typeof answer === 'string' ||
                        (Array.isArray(answer) && answer.every((item) => typeof item === 'string')),
                )
            );
        case 'long':
            return typeof value.text === 'string';
        default:
            return false;
    }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
