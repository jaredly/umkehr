import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';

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

    it('publishes the intended packages, ready to install', () => {
        type Manifest = {
            name: string;
            private?: boolean;
            dependencies?: Record<string, string>;
            publishConfig?: {access?: string};
            files?: string[];
            exports: Record<string, string | {types: string; default: string}>;
        };
        const manifests = readdirSync('..')
            .filter((dir) => existsSync(`../${dir}/package.json`))
            .map((dir) => JSON.parse(readFileSync(`../${dir}/package.json`, 'utf8')) as Manifest);
        const published = manifests.filter((manifest) => !manifest.private);
        const names = published.map((manifest) => manifest.name);

        // Publishing another package is a decision. Update this list when you make it.
        expect(names.sort()).toEqual([
            '@umkehr/branches',
            '@umkehr/core',
            '@umkehr/crdt',
            '@umkehr/migration',
            '@umkehr/peritext',
            '@umkehr/react',
            '@umkehr/react-core',
            '@umkehr/react-crdt',
            '@umkehr/react-rich-text',
            '@umkehr/richtext',
            'umkehr',
        ]);
        for (const {name, dependencies = {}, publishConfig, files, exports} of published) {
            // Scoped packages are private on npm unless they say otherwise.
            expect(publishConfig?.access, `${name} access`).toBe('public');
            expect(files, `${name} files`).toContain('dist');
            // `default` and not `import`, so that `require` can load them too.
            for (const target of Object.values(exports)) {
                if (typeof target === 'string') continue;
                expect(Object.keys(target), `${name} exports`).toEqual(['types', 'default']);
            }
            const held = Object.entries(dependencies)
                .filter(([dep, range]) => range.startsWith('workspace:') && !names.includes(dep))
                .map(([dep]) => dep);
            expect(held, `${name} depends on private packages`).toEqual([]);
        }
    });
});
