// Cambia la versión del programa en todo el repo de una vez, para que el tag, el ejecutable y la app coincidan.
// Uso: npm run bump 0.2.0
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const version = process.argv[2]?.replace(/^v/, '');
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('Uso: npm run bump <versión>   (por ejemplo: npm run bump 0.2.0)');
  process.exit(2);
}

const WORKSPACES = ['apps/server', 'apps/web', 'apps/mobile', 'apps/desktop', 'packages/shared'];

/**
 * Reemplaza en el texto en vez de reescribir el JSON entero: así no cambia el formato que deja prettier.
 * Falla si el patrón no aparece, para no dejar un archivo sin actualizar sin darse cuenta.
 */
function replaceIn(file, pattern) {
  const full = `${root}${file}`;
  const text = readFileSync(full, 'utf8');
  if (!pattern.test(text)) throw new Error(`No encontré la versión en ${file}`);
  writeFileSync(full, text.replace(pattern, `$1${version}"`));
  console.log(`  ${file}`);
}

console.log(`Versión ${version}:`);
for (const ws of WORKSPACES) replaceIn(`${ws}/package.json`, /^(\{\s*"name": "[^"]+",\s*"version": ")[^"]+"/);
replaceIn('apps/mobile/app.json', /("expo": \{[^{]*?"version": ")[^"]+"/);
// Sin esto el lockfile queda con la versión vieja de los paquetes del repo.
for (const ws of WORKSPACES) {
  replaceIn('package-lock.json', new RegExp(`("${ws}": \\{\\s*"name": "[^"]+",\\s*"version": ")[^"]+"`));
}

console.log(`
Siguiente paso: commit con estos cambios y después
  git tag v${version}
  git push origin v${version}
El workflow Release arma y publica la versión.`);
