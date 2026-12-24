// Empaqueta el servidor en un único archivo CommonJS (dist/bundle/server.cjs).
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const BUNDLE = `${root}dist/bundle/server.cjs`;
/** La versión del programa es la del servidor; scripts/bump.mjs la mantiene igual en todo el repo. */
const version = JSON.parse(readFileSync(`${root}apps/server/package.json`, 'utf8')).version;

export async function bundleServer() {
  await build({
    entryPoints: [`${root}apps/server/src/entry.ts`],
    outfile: BUNDLE,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    define: { __DSMN_BUNDLED__: 'true', __DSMN_VERSION__: JSON.stringify(version) },
    // import.meta solo se usa en la rama de desarrollo, que en el bundle nunca corre.
    logOverride: { 'empty-import-meta': 'silent' },
    logLevel: 'warning',
  });
  return BUNDLE;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(await bundleServer());
}
