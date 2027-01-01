import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import ts from 'typescript';
import {describe, expect, it} from 'vitest';

const repo = resolve('../..');
const read = (path: string) => readFileSync(join(repo, path), 'utf8');
const readme = read('README.md');
const guidePath = 'docs/crdt/getting-started.md';
const guide = read(guidePath);
const example = 'examples/crdt-todos';

/** What the shorter snippets assume from the text around them. Added only when a snippet lacks it. */
const assumed: Record<string, string> = {
    State: `type State = {
        title: string;
        tags: string[];
        count: number;
        settings?: {archived: boolean};
        item: Item;
    };`,
    Item: `type Item = {type: 'shape'; radius: number} | {type: 'text'; text: string};`,
    $: `declare const $: import('umkehr').PatchBuilder<State, 'type', import('umkehr').DraftPatch<State>>;`,
    state: `declare const state: State;`,
    initialState: `declare const initialState: State;`,
    item: `declare const item: Item;`,
    ctx: `declare const ctx: ReturnType<
        ReturnType<typeof import('umkehr/react').createHistoryContext<State, never>>[1]
    >;`,
    useValue: `import {useValue} from 'umkehr/react';`,
    dispatch: `declare function dispatch(draft: unknown, timing?: 'preview'): void;`,
};

const fenced = (markdown: string) =>
    [...markdown.matchAll(/^```(tsx?)\n([\s\S]*?)^```/gm)].map(([, ext, code]) => ({
        ext,
        code,
        line: markdown.slice(0, markdown.indexOf(code)).split('\n').length,
    }));

const snippets = fenced(readme).map(({ext, code, line}, index) => ({
    name: resolve(`readme-${index}-line-${line}.${ext}`),
    code,
}));

/**
 * A guide snippet that starts with `// path` is compiled as that file of the example package, so that
 * snippets can import each other. The same path can be shown twice; the later ones get their own name.
 */
const guideSnippets = fenced(guide).map(({ext, code, line}, index, all) => {
    const path = code.match(/^\/\/ (\S+\.tsx?)\n/)?.[1] ?? `src/guide-line-${line}.${ext}`;
    const repeat = all.slice(0, index).filter((other) => other.code.startsWith(`// ${path}\n`));
    const name = repeat.length ? path.replace(/(\.tsx?)$/, `.${repeat.length + 1}$1`) : path;
    return {name: join(repo, example, name), code};
});

const withAssumptions = (code: string) => {
    let full = code;
    // Assumptions can rely on each other, so repeat until nothing is missing.
    for (let added = true; added; ) {
        added = false;
        for (const [name, declaration] of Object.entries(assumed)) {
            const id = name.replace('$', '\\$');
            const used = new RegExp(`(?<![\\w$.'"])${id}(?![\\w$'":])`).test(full);
            const declared = new RegExp(
                `\\b(type|const|function) ${id}(?![\\w$])|import \\{[^}]*(?<![\\w$])${id}(?![\\w$])[^}]*\\}`,
            ).test(full);
            if (!used || declared) continue;
            full = `${full}\n${declaration}`;
            added = true;
        }
    }
    return `${full}\nexport {};`;
};

/** Type errors in a set of virtual files. Imports resolve from where each file is said to be. */
const compile = (files: Map<string, string>) => {
    const options: ts.CompilerOptions = {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        jsx: ts.JsxEmit.ReactJSX,
        strict: true,
        noEmit: true,
        skipLibCheck: true,
    };
    const host = ts.createCompilerHost(options);
    const {getSourceFile, fileExists, readFile} = host;
    host.fileExists = (file) => files.has(file) || fileExists(file);
    host.readFile = (file) => files.get(file) ?? readFile(file);
    host.getSourceFile = (file, target, ...rest) => {
        const text = files.get(file);
        return text === undefined
            ? getSourceFile(file, target, ...rest)
            : ts.createSourceFile(file, text, target);
    };
    const program = ts.createProgram([...files.keys()], options, host);
    return ts
        .getPreEmitDiagnostics(program)
        .map((error) => ts.formatDiagnostic(error, {...host, getNewLine: () => '\n'}));
};

const repositoryLinks = (markdown: string) =>
    [...markdown.matchAll(/github\.com\/jaredly\/umkehr\/(?:tree|blob)\/main\/([^)\s#]+)/g)].map(
        ([, path]) => path,
    );

const linkTargets = (markdown: string) =>
    [...markdown.matchAll(/\]\(([^)\s]+)\)/g)].map(([, target]) => target);

describe('README', () => {
    it('has snippets that compile', () => {
        expect(snippets.length).toBeGreaterThan(10);
        const files = new Map(snippets.map(({name, code}) => [name, withAssumptions(code)]));
        expect(compile(files)).toEqual([]);
    }, 60_000);

    it('links to files that exist', () => {
        // npm shows this file too, and relative links do not work there.
        expect(linkTargets(readme).filter((target) => !/^(https?:|#)/.test(target))).toEqual([]);
        const links = repositoryLinks(readme);
        expect(links.length).toBeGreaterThan(3);
        expect(links).toContain(guidePath);
        expect(links.filter((path) => !existsSync(join(repo, path)))).toEqual([]);
    });
});

describe('CRDT getting started guide', () => {
    it('has snippets that compile', () => {
        expect(guideSnippets.length).toBeGreaterThan(10);
        const files = new Map(guideSnippets.map(({name, code}) => [name, `${code}\nexport {};`]));
        expect(compile(files)).toEqual([]);
    }, 60_000);

    // The example's own tests run this code, so the guide must show what they run.
    it('quotes the example files word for word', () => {
        const quoted = fenced(guide).map(({code}) => code);
        const files = [
            'vite.config.ts',
            ...readdirSync(join(repo, example, 'src'))
                .filter((file) => !file.endsWith('.test.ts'))
                .map((file) => `src/${file}`),
        ];
        expect(files.filter((file) => !quoted.includes(read(`${example}/${file}`)))).toEqual([]);
    });

    it('links to files that exist', () => {
        const local = linkTargets(guide)
            .filter((target) => !/^(https?:|#)/.test(target))
            .map((target) => target.split('#')[0]);
        expect(local.length).toBeGreaterThan(1);
        expect(local.filter((path) => !existsSync(join(repo, dirname(guidePath), path)))).toEqual(
            [],
        );
    });
});
