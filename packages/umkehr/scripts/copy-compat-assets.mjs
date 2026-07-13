import {cpSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync} from 'node:fs';
import {dirname, join} from 'node:path';

const copyDir = (source, target) => {
    if (!existsSync(source)) return;
    rmSync(target, {recursive: true, force: true});
    mkdirSync(dirname(target), {recursive: true});
    cpSync(source, target, {recursive: true});
};

copyDir('../block-crdt/dist', 'dist/src/block-crdt');
copyDir('../block-richtext/dist', 'dist/src/block-richtext');

const cssFiles = [
    ['../block-editor/src/style.css', 'dist/src/block-editor/style.css'],
    [
        '../block-editor/src/defaultBlockEditorPlugins.css',
        'dist/src/block-editor/defaultBlockEditorPlugins.css',
    ],
    ...readdirSync('../block-editor/src/plugins')
        .filter((file) => file.endsWith('.css'))
        .map((file) => [
            `../block-editor/src/plugins/${file}`,
            `dist/src/block-editor/plugins/${file}`,
        ]),
];

for (const [source, target] of cssFiles) {
    mkdirSync(dirname(target), {recursive: true});
    copyFileSync(source, target);
}
