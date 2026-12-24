import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = new URL('../', import.meta.url);
const configFiles = ['./vite.host.config.ts', './vite.client.config.ts'];

const results = await Promise.all(configFiles.map(configFile => build({
  mode: process.env.BUILD_MODE ?? 'prod',
  configFile: fileURLToPath(new URL(configFile, import.meta.url)),
  build: { write: false },
})));

// HealthPanel already mounts the complete component stylesheet from client.js.
const outputs = results.flat().flatMap(result => result.output).filter(output => output.fileName !== 'client.css');

await Promise.all(outputs.map(async output => {
  const path = new URL(output.fileName, root);
  const contents = Buffer.from(output.type === 'chunk' ? output.code : output.source);
  const previous = await readFile(path).catch(error => {
    if (error.code === 'ENOENT') return;
    throw error;
  });

  if (!previous?.equals(contents)) await writeFile(path, contents);
}));
