import {expect, it} from 'vitest';

const packageImportTimeoutMs = 15_000;

it('imports the built block rich text entry point', async () => {
    const blockRichTextPkg = await import('@umkehr/block-richtext');

    expect(typeof blockRichTextPkg.blockRichText).toBe('function');
    expect(typeof blockRichTextPkg.blockRichTextLeafPlugin).toBe('object');
    expect(typeof blockRichTextPkg.materializeBlockRichTextValue).toBe('function');
    expect(blockRichTextPkg.BLOCK_RICH_TEXT_LEAF_PLUGIN_ID).toBe('umkehr.block-rich-text');
}, packageImportTimeoutMs);
