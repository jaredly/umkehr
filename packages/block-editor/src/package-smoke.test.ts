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
    it('imports the built block editor entry point separately', async () => {
        expect(existsSync('dist/index.js')).toBe(true);

        const output = execFileSync(
            process.execPath,
            [
                '-e',
                [
                    "const blockEditorPkg = await import('@umkehr/block-editor');",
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
        expect(existsSync('dist/plugins/code.js')).toBe(true);
        expect(existsSync('dist/plugins/polls.js')).toBe(true);
        expect(existsSync('dist/plugins/table.js')).toBe(true);

        const output = execFileSync(
            process.execPath,
            [
                '-e',
                [
                    "const [pluginsPkg, codePkg, pollsPkg, tablePkg] = await Promise.all([",
                    "  import('@umkehr/block-editor/plugins'),",
                    "  import('@umkehr/block-editor/plugins/code'),",
                    "  import('@umkehr/block-editor/plugins/polls'),",
                    "  import('@umkehr/block-editor/plugins/table'),",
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

    it('publishes block editor CSS entrypoints', () => {
        const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
            exports: Record<string, unknown>;
            sideEffects: unknown;
        };

        expect(packageJson.exports['./style.css']).toBe('./dist/style.css');
        expect(packageJson.exports['./defaultBlockEditorPlugins.css']).toBe(
            './dist/defaultBlockEditorPlugins.css',
        );
        expect(packageJson.exports['./plugins']).toEqual({
            types: './dist/plugins/index.d.ts',
            import: './dist/plugins/index.js',
        });
        expect(packageJson.exports['./plugins/code']).toEqual({
            types: './dist/plugins/code.d.ts',
            import: './dist/plugins/code.js',
        });
        expect(packageJson.exports['./legacyRichTextPlugins.css']).toBeUndefined();
        expect(packageJson.exports['./plugins/*.css']).toBe('./dist/plugins/*.css');
        expect(packageJson.sideEffects).toEqual(['**/*.css']);
        expect(existsSync('dist/style.css')).toBe(true);
        expect(existsSync('dist/defaultBlockEditorPlugins.css')).toBe(true);
        expect(existsSync('dist/plugins/annotations.css')).toBe(true);
        expect(existsSync('dist/plugins/defaultBlockEditorUi.css')).toBe(true);
        expect(readFileSync('dist/defaultBlockEditorPlugins.css', 'utf8')).toContain(
            "@import './plugins/table.css';",
        );
        expect(readFileSync('dist/defaultBlockEditorPlugins.css', 'utf8')).toContain(
            "@import './plugins/defaultBlockEditorUi.css';",
        );
        expect(readFileSync('dist/defaultBlockEditorPlugins.css', 'utf8')).not.toContain(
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
        const presetCss = readFileSync('src/defaultBlockEditorPlugins.css', 'utf8');
        const copyCssScript = readFileSync('scripts/copy-css.mjs', 'utf8');
        let previousIndex = -1;

        expect(packageJson.exports['./plugins/*.css']).toBe('./dist/plugins/*.css');
        expect(copyCssScript).toContain("readdirSync('src/plugins')");
        expect(copyCssScript).toContain("file.endsWith('.css')");

        for (const href of styleImports) {
            const cssFile = href.replace('@umkehr/block-editor/plugins/', '');
            const importLine = `@import './plugins/${cssFile}';`;
            expect(href).toMatch(/^@umkehr\/block-editor\/plugins\/[^/]+\.css$/);
            expect(existsSync(`src/plugins/${cssFile}`)).toBe(true);
            expect(packageJson.exports[`./plugins/${cssFile}`] ?? packageJson.exports['./plugins/*.css'])
                .toBe('./dist/plugins/*.css');
            expect(presetCss).toContain(importLine);
            const index = presetCss.indexOf(importLine);
            expect(index).toBeGreaterThan(previousIndex);
            previousIndex = index;
        }
    });
});
