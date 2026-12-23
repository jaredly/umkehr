import {describe, expect, it} from 'vitest';
import {
    initialArtifactsForApp,
    prepareDocumentInitParamsForApp,
    type CrdtAppDefinition,
} from './document';

type State = {title: string};
type Init = {title: string};

const app = {
    documentInit: {
        defaultParams: (): Init => ({title: 'Untitled'}),
        validate(input: Init) {
            return input.title.trim()
                ? ({success: true, data: input} as const)
                : ({success: false, message: 'Title is required'} as const);
        },
        prepare: (input: Init) => ({title: input.title.trim()}),
        initialState: (input: Init): State => ({title: input.title}),
        initialArtifacts: (input: Init) => [
            {id: 'title', kind: 'text', version: 1, fingerprintHash: 'hash', data: input.title},
        ],
    },
} as CrdtAppDefinition<State>;

describe('document initialization', () => {
    it('validates prepared parameters and derives initial artifacts', async () => {
        const prepared = await prepareDocumentInitParamsForApp(app, {title: '  Notes  '});
        expect(prepared).toEqual({title: 'Notes'});
        expect(initialArtifactsForApp(app, prepared)).toEqual([
            {
                id: 'title',
                kind: 'text',
                version: 1,
                fingerprintHash: 'hash',
                data: 'Notes',
            },
        ]);
    });

    it('rejects invalid initialization parameters', async () => {
        await expect(prepareDocumentInitParamsForApp(app, {title: ' '})).rejects.toThrow(
            'Title is required',
        );
    });
});
