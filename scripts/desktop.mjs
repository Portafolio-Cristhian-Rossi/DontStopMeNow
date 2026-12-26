// App de escritorio de Windows (Electron).
//   node scripts/desktop.mjs         → instalador en release/desktop/ (DontStopMeNow-Setup-<versión>.exe + latest.yml)
//   node scripts/desktop.mjs --run   → la abre sin instalar, para probar
import { execSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const appDir = `${root}apps/desktop`;
const version = JSON.parse(readFileSync(`${appDir}/package.json`, 'utf8')).version;
const run = process.argv.includes('--run');

console.log('1/3 Compilando la web…');
execSync('npm run build', { cwd: root, stdio: 'inherit' });

console.log('2/3 Empaquetando la app (servidor incluido)…');
await esbuild({
  entryPoints: [`${appDir}/src/main.ts`],
  outfile: `${appDir}/dist/main.cjs`,
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  // electron lo pone Electron; todo lo demás (servidor, electron-updater) va adentro: la app no lleva node_modules.
  external: ['electron'],
  define: { __DSMN_BUNDLED__: 'true', __DSMN_VERSION__: JSON.stringify(version) },
  logOverride: { 'empty-import-meta': 'silent' },
  logLevel: 'warning',
});

if (run) {
  console.log('3/3 Abriendo la app…');
  const electron = createRequire(import.meta.url)('electron');
  spawn(electron, [appDir, ...process.argv.slice(2).filter((a) => a !== '--run')], {
    stdio: 'inherit',
  }).on('exit', (code) => process.exit(code ?? 0));
} else {
  console.log('3/3 Armando el instalador…');
  const { Arch, build, Platform } = await import('electron-builder');
  await build({
    targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
    projectDir: appDir,
    // Lo publica el workflow Release, no electron-builder.
    publish: 'never',
    config: {
      appId: 'com.dontstopmenow.app',
      productName: 'DontStopMeNow',
      // El instalador por usuario nombra la carpeta con el nombre del paquete (@dsmn/desktop → "@dsmndesktop").
      extraMetadata: { name: 'DontStopMeNow' },
      // npm la instala en la raíz del repo y electron-builder no la encuentra solo.
      electronVersion: createRequire(import.meta.url)('electron/package.json').version,
      copyright: 'Cristhian Rossi',
      directories: { output: `${root}release/desktop`, buildResources: 'build' },
      files: ['dist/main.cjs', 'package.json'],
      extraResources: [
        { from: '../web/dist', to: 'web' },
        { from: 'build/icon.ico', to: 'icon.ico' },
      ],
      // Las dependencias ya van dentro de main.cjs: no hay node_modules que copiar ni recompilar.
      npmRebuild: false,
      win: { icon: 'build/icon.ico', target: 'nsis' },
      nsis: {
        oneClick: true,
        perMachine: false,
        createDesktopShortcut: true,
        createStartMenuShortcut: true,
        shortcutName: 'DontStopMeNow',
        runAfterFinish: true,
        // Nunca en true: borraría %APPDATA%\DontStopMeNow, que es la carpeta de la biblioteca, las listas y los
        // celulares vinculados.
        deleteAppDataOnUninstall: false,
        artifactName: 'DontStopMeNow-Setup-${version}.${ext}',
      },
      // Para que la app sepa dónde buscar versiones nuevas (latest.yml en las versiones de GitHub).
      publish: { provider: 'github', owner: 'Portafolio-Cristhian-Rossi', repo: 'DontStopMeNow' },
    },
  });
  console.log(`Listo: ${root}release/desktop/DontStopMeNow-Setup-${version}.exe`);
}
