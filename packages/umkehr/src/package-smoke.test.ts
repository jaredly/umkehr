import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {
    basicMarksPlugin,
    BlockRichTextEditor,
    createBlockEditorRegistry,
    defaultBlockEditorCrdtPlugins,
    defaultBlockEditorPlugins,
    defaultBlockEditorUiPlugin,
    headingsPlugin,
    linksPlugin,
    styleImportsFromRegistry,
} from '@umkehr/block-editor';

const packageImportTimeoutMs = 15_000;

describe('package exports', () => {
    it('imports the built root entry point without pulling in React bindings', async () => {
        expect(existsSync('dist/src/index.js')).toBe(true);

        const pkg = await import('umkehr');

        expect(typeof pkg.createPatchBuilder).toBe('function');
        expect(typeof pkg.createPatchBuilderWithContext).toBe('function');
        expect(typeof pkg.applyPatch).toBe('function');
        expect(typeof pkg.invertPatch).toBe('function');
        expect(typeof pkg.resolveAndApply).toBe('function');
        expect(typeof pkg.blankHistory).toBe('function');
        expect('createPatchValidator' in pkg).toBe(false);
        expect('validatePatch' in pkg).toBe(false);
        expect('createStateContext' in pkg).toBe(false);
        expect('createHistoryContext' in pkg).toBe(false);
        expect('createSyncedContext' in pkg).toBe(false);
    }, packageImportTimeoutMs);

    it('imports the built validation entry point separately', async () => {
        expect(existsSync('dist/src/compat/validation.js')).toBe(true);

        const validationPkg = await import('umkehr/validation');

        expect(typeof validationPkg.createPatchValidator).toBe('function');
        expect(typeof validationPkg.validatePatch).toBe('function');
        expect(typeof validationPkg.PatchValidationError).toBe('function');
    }, packageImportTimeoutMs);

    it('imports the built CRDT entry point separately', async () => {
        expect(existsSync('dist/src/compat/crdt.js')).toBe(true);

        const crdtPkg = await import('umkehr/crdt');

        expect(typeof crdtPkg.createCrdtDocument).toBe('function');
        expect(typeof crdtPkg.createCrdtUpdates).toBe('function');
        expect(typeof crdtPkg.applyCrdtUpdate).toBe('function');
        expect(typeof crdtPkg.createCrdtUpdateValidator).toBe('function');
        expect(typeof crdtPkg.validateCrdtUpdate).toBe('function');
        expect(typeof crdtPkg.CrdtUpdateValidationError).toBe('function');
    }, packageImportTimeoutMs);

    it('imports the built rich text entry point separately', async () => {
        expect(existsSync('dist/src/compat/richtext.js')).toBe(true);

        const richTextPkg = await import('umkehr/richtext');

        expect(typeof richTextPkg.richText).toBe('function');
        expect(typeof richTextPkg.richTextFromPlainText).toBe('function');
        expect(typeof richTextPkg.materializeRichText).toBe('function');
        expect(typeof richTextPkg.materializeRichTextValue).toBe('function');
    }, packageImportTimeoutMs);

    it('imports the built block rich text entry point separately', async () => {
        expect(existsSync('dist/src/compat/block-richtext.js')).toBe(true);

        const blockRichTextPkg = await import('umkehr/block-richtext');

        expect(typeof blockRichTextPkg.blockRichText).toBe('function');
        expect(typeof blockRichTextPkg.blockRichTextLeafPlugin).toBe('object');
        expect(typeof blockRichTextPkg.materializeBlockRichTextValue).toBe('function');
        expect(blockRichTextPkg.BLOCK_RICH_TEXT_LEAF_PLUGIN_ID).toBe('umkehr.block-rich-text');
    }, packageImportTimeoutMs);

    it('imports the built block editor entry point separately', async () => {
        expect(existsSync('dist/src/compat/block-editor.js')).toBe(true);

        const output = execFileSync(
            process.execPath,
            [
                '-e',
                [
                    "const blockEditorPkg = await import('umkehr/block-editor');",
                    'console.log(JSON.stringify({',
                    '  componentType: typeof blockEditorPkg.BlockRichTextEditor,',
                    '  basicMarksId: blockEditorPkg.basicMarksPlugin.id,',
                    '  linksId: blockEditorPkg.linksPlugin.id,',
                    '  headingsId: blockEditorPkg.headingsPlugin.id,',
                    '  defaultUiId: blockEditorPkg.defaultBlockEditorUiPlugin.id,',
                    "  hasInsertText: 'insertText' in blockEditorPkg,",
                    "  hasCreateAnnotation: 'createAnnotation' in blockEditorPkg,",
                    "  hasHighlightCode: 'highlightCode' in blockEditorPkg,",
                    "  hasImagePreview: 'ImagePreview' in blockEditorPkg,",
                    "  hasLegacyPreset: 'legacyRichTextPlugins' in blockEditorPkg,",
                    "  hasLegacyUi: 'legacyRichTextUiPlugin' in blockEditorPkg,",
                    "  hasLegacyBlocks: 'legacyRichTextBlocksPlugin' in blockEditorPkg,",
                    "  hasLegacyCrdtPlugins: 'legacyRichTextCrdtPlugins' in blockEditorPkg,",
                    "  hasLegacyCrdtRegistry: 'legacyRichTextCrdtRegistry' in blockEditorPkg,",
                    '  defaultPluginIds: blockEditorPkg.defaultBlockEditorPlugins.map((plugin) => plugin.id),',
                    '}));',
                ].join('\n'),
            ],
            {encoding: 'utf8'},
        );
        const exported = JSON.parse(output) as {
            componentType: string;
            basicMarksId: string;
            linksId: string;
            headingsId: string;
            defaultUiId: string;
            hasInsertText: boolean;
            hasCreateAnnotation: boolean;
            hasHighlightCode: boolean;
            hasImagePreview: boolean;
            hasLegacyPreset: boolean;
            hasLegacyUi: boolean;
            hasLegacyBlocks: boolean;
            hasLegacyCrdtPlugins: boolean;
            hasLegacyCrdtRegistry: boolean;
            defaultPluginIds: string[];
        };

        expect(exported.componentType).toBe('function');
        expect(exported.basicMarksId).toBe('basic-marks');
        expect(exported.linksId).toBe('links');
        expect(exported.headingsId).toBe('headings');
        expect(exported.defaultUiId).toBe('default-block-editor-ui');
        expect(exported.hasInsertText).toBe(false);
        expect(exported.hasCreateAnnotation).toBe(false);
        expect(exported.hasHighlightCode).toBe(false);
        expect(exported.hasImagePreview).toBe(false);
        expect(exported.hasLegacyPreset).toBe(false);
        expect(exported.hasLegacyUi).toBe(false);
        expect(exported.hasLegacyBlocks).toBe(false);
        expect(exported.hasLegacyCrdtPlugins).toBe(false);
        expect(exported.hasLegacyCrdtRegistry).toBe(false);
        expect(exported.defaultPluginIds).toContain('table');
    }, packageImportTimeoutMs);

    it('imports public block editor plugin owner modules separately', async () => {
        expect(existsSync('dist/src/compat/block-editor/plugins/code.js')).toBe(true);
        expect(existsSync('dist/src/compat/block-editor/plugins/polls.js')).toBe(true);
        expect(existsSync('dist/src/compat/block-editor/plugins/table.js')).toBe(true);

        const output = execFileSync(
            process.execPath,
            [
                '-e',
                [
                    "const [pluginsPkg, codePkg, pollsPkg, tablePkg] = await Promise.all([",
                    "  import('umkehr/block-editor/plugins'),",
                    "  import('umkehr/block-editor/plugins/code'),",
                    "  import('umkehr/block-editor/plugins/polls'),",
                    "  import('umkehr/block-editor/plugins/table'),",
                    ']);',
                    'console.log(JSON.stringify({',
                    '  aggregateCodeId: pluginsPkg.codePlugin.id,',
                    '  aggregateHighlightType: typeof pluginsPkg.highlightCode,',
                    '  codeId: codePkg.codePlugin.id,',
                    '  highlightType: typeof codePkg.highlightCode,',
                    '  pollsId: pollsPkg.pollsPlugin.id,',
                    '  choiceResultsType: typeof pollsPkg.choiceResults,',
                    '  tableId: tablePkg.tablePlugin.id,',
                    '  tableSelectionId: tablePkg.tableSelectionPluginBundle.id,',
                    '}));',
                ].join('\n'),
            ],
            {encoding: 'utf8'},
        );
        const exported = JSON.parse(output) as {
            aggregateCodeId: string;
            aggregateHighlightType: string;
            codeId: string;
            highlightType: string;
            pollsId: string;
            choiceResultsType: string;
            tableId: string;
            tableSelectionId: string;
        };

        expect(exported.aggregateCodeId).toBe('code');
        expect(exported.aggregateHighlightType).toBe('function');
        expect(exported.codeId).toBe('code');
        expect(exported.highlightType).toBe('function');
        expect(exported.pollsId).toBe('polls');
        expect(exported.choiceResultsType).toBe('function');
        expect(exported.tableId).toBe('table');
        expect(exported.tableSelectionId).toBe('table-selection');
    }, packageImportTimeoutMs);

    it('imports the built React entry point separately', async () => {
        expect(existsSync('dist/src/compat/react.js')).toBe(true);

        const reactPkg = await import('umkehr/react');

        expect(typeof reactPkg.createStateContext).toBe('function');
        expect(typeof reactPkg.createHistoryContext).toBe('function');
        expect(typeof reactPkg.useValue).toBe('function');
    }, packageImportTimeoutMs);

    it('imports the built React CRDT entry point separately', async () => {
        expect(existsSync('dist/src/compat/react-crdt.js')).toBe(true);

        const reactCrdtPkg = await import('umkehr/react-crdt');

        expect(typeof reactCrdtPkg.createSyncedContext).toBe('function');
        expect('RichTextEditor' in reactCrdtPkg).toBe(false);
        expect(typeof reactCrdtPkg.useValue).toBe('function');
    }, packageImportTimeoutMs);

    it('imports the built React rich text entry point separately', async () => {
        expect(existsSync('dist/src/compat/react-rich-text.js')).toBe(true);

        const reactRichTextPkg = await import('umkehr/react-rich-text');

        expect(typeof reactRichTextPkg.RichTextEditor).toBe('function');
    }, packageImportTimeoutMs);

    it('imports the built Remix entry point separately', async () => {
        expect(existsSync('dist/src/compat/remix.js')).toBe(true);

        const remixPkg = await import('umkehr/remix');

        expect(typeof remixPkg.createStateContext).toBe('function');
        expect(typeof remixPkg.createHistoryContext).toBe('function');
    }, packageImportTimeoutMs);

    it('publishes block editor CSS entrypoints', () => {
        const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
            exports: Record<string, unknown>;
            sideEffects: unknown;
        };

        expect(packageJson.exports['./block-editor/style.css']).toBe('./dist/src/block-editor/style.css');
        expect(packageJson.exports['./block-editor/defaultBlockEditorPlugins.css']).toBe(
            './dist/src/block-editor/defaultBlockEditorPlugins.css',
        );
        expect(packageJson.exports['./block-editor/plugins']).toEqual({
            types: './dist/src/compat/block-editor/plugins.d.ts',
            import: './dist/src/compat/block-editor/plugins.js',
        });
        expect(packageJson.exports['./block-editor/plugins/code']).toEqual({
            types: './dist/src/compat/block-editor/plugins/code.d.ts',
            import: './dist/src/compat/block-editor/plugins/code.js',
        });
        expect(packageJson.exports['./block-editor/*']).toBeUndefined();
        expect(packageJson.exports['./block-editor/legacyRichTextPlugins.css']).toBeUndefined();
        expect(packageJson.exports['./block-editor/plugins/*.css']).toBe('./dist/src/block-editor/plugins/*.css');
        expect(packageJson.sideEffects).toEqual(['**/*.css']);
        expect(existsSync('dist/src/block-editor/style.css')).toBe(true);
        expect(existsSync('dist/src/block-editor/defaultBlockEditorPlugins.css')).toBe(true);
        expect(existsSync('dist/src/block-editor/plugins/annotations.css')).toBe(true);
        expect(existsSync('dist/src/block-editor/plugins/defaultBlockEditorUi.css')).toBe(true);
        expect(readFileSync('dist/src/block-editor/defaultBlockEditorPlugins.css', 'utf8')).toContain(
            "@import './plugins/table.css';",
        );
        expect(readFileSync('dist/src/block-editor/defaultBlockEditorPlugins.css', 'utf8')).toContain(
            "@import './plugins/defaultBlockEditorUi.css';",
        );
        expect(readFileSync('dist/src/block-editor/defaultBlockEditorPlugins.css', 'utf8')).not.toContain(
            'legacyRichText',
        );
    });

    it('exports the public block editor component, plugins, and full preset', () => {
        expect(typeof BlockRichTextEditor).toBe('function');
        expect(basicMarksPlugin.id).toBe('basic-marks');
        expect(linksPlugin.id).toBe('links');
        expect(headingsPlugin.id).toBe('headings');
        expect(defaultBlockEditorUiPlugin.id).toBe('default-block-editor-ui');
        expect(defaultBlockEditorCrdtPlugins.map((plugin) => plugin.id)).toEqual([
            'annotations',
            'polls',
            'table-selection',
            'table',
        ]);
        expect(defaultBlockEditorPlugins.map((plugin) => plugin.id)).toContain('table');
    });

    it('keeps bundled plugin style declarations aligned with package CSS entrypoints', () => {
        const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
            exports: Record<string, unknown>;
        };
        const registry = createBlockEditorRegistry(defaultBlockEditorPlugins);
        const styleImports = styleImportsFromRegistry(registry);
        const presetCss = readFileSync('../block-editor/src/defaultBlockEditorPlugins.css', 'utf8');
        const copyCssScript = readFileSync('scripts/copy-compat-assets.mjs', 'utf8');
        let previousIndex = -1;

        expect(packageJson.exports['./block-editor/plugins/*.css']).toBe('./dist/src/block-editor/plugins/*.css');
        expect(copyCssScript).toContain("readdirSync('../block-editor/src/plugins')");
        expect(copyCssScript).toContain("file.endsWith('.css')");

        for (const href of styleImports) {
            const cssFile = href.replace('@umkehr/block-editor/plugins/', '');
            const importLine = `@import './plugins/${cssFile}';`;
            expect(href).toMatch(/^@umkehr\/block-editor\/plugins\/[^/]+\.css$/);
            expect(existsSync(`../block-editor/src/plugins/${cssFile}`)).toBe(true);
            expect(packageJson.exports[`./block-editor/plugins/${cssFile}`] ?? packageJson.exports['./block-editor/plugins/*.css'])
                .toBe('./dist/src/block-editor/plugins/*.css');
            expect(presetCss).toContain(importLine);
            const index = presetCss.indexOf(importLine);
            expect(index).toBeGreaterThan(previousIndex);
            previousIndex = index;
        }
    });
});
