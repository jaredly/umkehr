import {copyFileSync, mkdirSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';

const cssFiles = [
    'src/style.css',
    'src/defaultBlockEditorPlugins.css',
    ...readdirSync('src/plugins')
        .filter((file) => file.endsWith('.css'))
        .map((file) => `src/plugins/${file}`),
];

for (const source of cssFiles) {
    const target = join('dist', source.replace(/^src\//, ''));
    mkdirSync(dirname(target), {recursive: true});
    copyFileSync(source, target);
}
