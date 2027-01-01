import {existsSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import ts from 'typescript';
import {describe, expect, it} from 'vitest';

const repo = resolve('../..');
const readme = readFileSync(join(repo, 'README.md'), 'utf8');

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

const snippets = [...readme.matchAll(/^```(tsx?)\n([\s\S]*?)^```/gm)].map(([, ext, code], index) => {
    const line = readme.slice(0, readme.indexOf(code)).split('\n').length;
    return {name: resolve(`readme-${index}-line-${line}.${ext}`), code};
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

describe('README', () => {
    it('has snippets that compile', () => {
        expect(snippets.length).toBeGreaterThan(10);
        const files = new Map(snippets.map(({name, code}) => [name, withAssumptions(code)]));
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
        const errors = ts
            .getPreEmitDiagnostics(program)
            .map((error) => ts.formatDiagnostic(error, {...host, getNewLine: () => '\n'}));
        expect(errors).toEqual([]);
    }, 60_000);

    it('links to files that exist', () => {
        // npm shows this file too, and relative links do not work there.
        expect(readme).not.toMatch(/\]\(\.{1,2}\//);
        const links = [
            ...readme.matchAll(/github\.com\/jaredly\/umkehr\/(?:tree|blob)\/main\/([^)\s#]+)/g),
        ].map(([, path]) => path);
        expect(links.length).toBeGreaterThan(3);
        expect(links.filter((path) => !existsSync(join(repo, path)))).toEqual([]);
    });
});
