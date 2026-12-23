import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const assetsDirectory = fileURLToPath(new URL('../dist/assets/', import.meta.url));
const cssFiles = readdirSync(assetsDirectory).filter((file) => file.endsWith('.css'));

if (!cssFiles.length) {
    throw new Error('Block Notes build emitted no CSS assets.');
}

const css = cssFiles
    .map((file) => readFileSync(join(assetsDirectory, file), 'utf8'))
    .join('\n');

const requiredSelectors = ['.blockList', '.blockRow', '.slashCommandPopover'];
const unrelatedSelectors = [
    '.jigsawViewport',
    '.wordsearchBoard',
    '.todoItem',
    '.richNotesPanel',
    '.whiteboardViewport',
];

const missing = requiredSelectors.filter((selector) => !css.includes(selector));
const unexpected = unrelatedSelectors.filter((selector) => css.includes(selector));

if (missing.length || unexpected.length) {
    const failures = [
        missing.length ? `missing required selectors: ${missing.join(', ')}` : '',
        unexpected.length ? `contains unrelated app selectors: ${unexpected.join(', ')}` : '',
    ].filter(Boolean);
    throw new Error(`Block Notes CSS bundle check failed: ${failures.join('; ')}`);
}

console.log(`Block Notes CSS bundle check passed (${cssFiles.length} asset(s)).`);
