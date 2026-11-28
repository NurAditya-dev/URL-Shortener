import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const source = new URL('../../../public/', import.meta.url);
const output = new URL('../public/', import.meta.url);
await mkdir(output, { recursive: true });
await cp(new URL('assets/', source), new URL('assets/', output), { recursive: true });
const html = await readFile(new URL('index.html', source), 'utf8');
await writeFile(new URL('index.html', output), html.replace('maxlength="8192"', 'maxlength="2048"'));
