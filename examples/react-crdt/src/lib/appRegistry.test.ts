import {describe, expect, it} from 'vitest';
import {apps, registeredAppForId} from './appRegistry';
import {routeIdForRegisteredApp} from '@umkehr/react-crdt-app';
import {createPatchBuilder} from '@umkehr/core';
import {applyCrdtUpdate, createCrdtUpdates, hlc} from '@umkehr/crdt';
import {
    BLOCK_RICH_TEXT_LEAF_PLUGIN_ID,
    blockRichTextBuilderExtension,
    blockRichTextRootBlockId,
    blockRichTextToString,
} from '@umkehr/block-richtext';
import {cloneSerializableCrdtLocalHistory, createInitialCrdtHistory} from '@umkehr/crdt-app';
import {validateCrdtUpdatesForApp} from '@umkehr/react-crdt-document';
import {schemaFingerprint, schemaFingerprintHash} from '@umkehr/crdt-app';
import {blockNotesApp} from '@umkehr/app-block-notes';
import type {BlockNotesState} from '@umkehr/app-block-notes';
import {richNotesApp} from '@umkehr/app-rich-notes';
import {
    todoFixtureV1FingerprintHash,
    todoFixtureV2FingerprintHash,
    todoFixtureV3FingerprintHash,
} from '@umkehr/example-migration-fixtures/todos';

describe('app registry', () => {
    it('allows @ versions in URL app ids without changing AppDefinition.id', () => {
        const registered = registeredAppForId('todos@1');
        expect(registered.app.id).toBe('todos');
        expect(routeIdForRegisteredApp(registered)).toBe('todos@1');
        expect(apps.map((app) => app.id)).toContain('todos@3');
    });

    it('keeps registered todo schemas aligned with their migration fingerprints', () => {
        expect(schemaFingerprintHash(registeredAppForId('todos@1').app)).toBe(
            todoFixtureV1FingerprintHash,
        );
        expect(schemaFingerprintHash(registeredAppForId('todos').app)).toBe(
            todoFixtureV2FingerprintHash,
        );
        expect(schemaFingerprintHash(registeredAppForId('todos@3').app)).toBe(
            todoFixtureV3FingerprintHash,
        );
    });

    it('registers the block notes fixture with its leaf plugin and validates block updates', () => {
        const registered = registeredAppForId('block-notes');
        expect(registered.app.id).toBe('block-notes');
        expect(apps.map((app) => app.id)).toContain('block-notes');
        expect(blockNotesApp.leafPlugins?.map((plugin) => plugin.id)).toEqual([
            BLOCK_RICH_TEXT_LEAF_PLUGIN_ID,
        ]);
        expect(schemaFingerprint(blockNotesApp)).toContain(BLOCK_RICH_TEXT_LEAF_PLUGIN_ID);

        const history = createInitialCrdtHistory(blockNotesApp);
        const $ = createPatchBuilder<BlockNotesState, [typeof blockRichTextBuilderExtension]>({
            builderExtensions: [blockRichTextBuilderExtension],
        });
        const updates = createCrdtUpdates(
            history.doc,
            $.body.$block.insertText({block: blockRichTextRootBlockId(), offset: 0, text: 'hi'}),
            hlc.pack(hlc.init('alice', 1)),
            {sessionId: 'alice'},
        );

        expect(updates).toHaveLength(2);
        expect(validateCrdtUpdatesForApp(updates, blockNotesApp)).toHaveLength(2);

        const doc = updates.reduce(applyCrdtUpdate, history.doc);
        expect(blockRichTextToString(doc.state.body)).toContain('hi');
    });

    it('serializes the rich notes initial CRDT history for IndexedDB', () => {
        const history = createInitialCrdtHistory(richNotesApp);

        expect(() => structuredClone(cloneSerializableCrdtLocalHistory(history))).not.toThrow();
    });

    it('fails initial block notes document creation without the required plugin', () => {
        expect(() =>
            createInitialCrdtHistory({
                ...blockNotesApp,
                leafPlugins: [],
            }),
        ).toThrow(/Missing required leaf CRDT plugin/);
    });
});
