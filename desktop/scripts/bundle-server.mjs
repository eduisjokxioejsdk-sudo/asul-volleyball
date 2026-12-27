// ============================================================================
// Regroupe tout le backend Express/Socket.IO et ses dépendances JS en UN SEUL
// fichier `resources/server-payload/server/src/index.js` (+ `archiver.js` pour
// les sauvegardes ZIP d'Electron), en ne conservant à part que l'extension
// native C++ `sqlite3` (node_sqlite3.node).
//
// Pourquoi : copier `server/node_modules` en vrac embarquait ~5 000 petits
// fichiers .js hors de l'archive .asar. Sous Windows (NTFS + Windows Defender),
// chaque mise à jour NSIS mettait 3 à 5 minutes à effacer puis réécrire ces
// milliers de fichiers. Avec ce bundle (~13 fichiers au total), l'application
// de la mise à jour silencieuse en arrière-plan tombe à ~2–4 secondes.
//
// Pourquoi le sous-dossier `server/` : electron-builder copie `extraResources`
// avec un filtre (app-builder-lib/fileMatcher → util/filter) qui refuse un
// dossier `node_modules` placé à la RACINE de la source copiée
// (`relative === "node_modules"` → false). En passant par
// `resources/server-payload` → `to: .`, le `node_modules` embarqué se retrouve
// sous `server/node_modules` : il n'est plus à la racine, donc il est bien copié
// dans `resources/server/node_modules` du paquet final.
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.join(__dirname, '..');
const ROOT_DIR = path.join(DESKTOP_DIR, '..');
const SERVER_DIR = path.join(ROOT_DIR, 'server');
const CLIENT_DIR = path.join(ROOT_DIR, 'client');
const OUT_ROOT = path.join(DESKTOP_DIR, 'resources', 'server-payload');
// Sous-dossier `server/` : voir l'explication en tête de fichier (filtre
// electron-builder sur un `node_modules` racine).
const OUT_DIR = path.join(OUT_ROOT, 'server');

// Charge esbuild depuis client/node_modules (fourni par Vite, aucune dépendance à ajouter)
const clientRequire = createRequire(path.join(CLIENT_DIR, 'package.json'));
const serverRequire = createRequire(path.join(SERVER_DIR, 'package.json'));
const esbuild = clientRequire('esbuild');

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function countFiles(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFiles(full);
    else count += 1;
  }
  return count;
}

console.log('[bundle-server] Nettoyage de resources/server-payload…');
fs.rmSync(OUT_ROOT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT_DIR, 'src'), { recursive: true });

// 1. Bundle principal du serveur Express + Socket.IO
console.log('[bundle-server] Compilation du serveur Node en un fichier unique…');
await esbuild.build({
  entryPoints: [path.join(SERVER_DIR, 'src', 'index.js')],
  outfile: path.join(OUT_DIR, 'src', 'index.js'),
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  external: ['sqlite3'],
  legalComments: 'none',
  logLevel: 'warning',
});

// 2. Bundle de `archiver` utilisé par desktop/main.js pour la sauvegarde ZIP des données
await esbuild.build({
  stdin: {
    contents: "module.exports = require('archiver');",
    resolveDir: SERVER_DIR,
    sourcefile: 'archiver-entry.js',
  },
  outfile: path.join(OUT_DIR, 'archiver.js'),
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  legalComments: 'none',
  logLevel: 'warning',
});

// 3. Métadonnées version.json + package.json minimal
const serverPkg = JSON.parse(fs.readFileSync(path.join(SERVER_DIR, 'package.json'), 'utf8'));
fs.writeFileSync(
  path.join(OUT_DIR, 'package.json'),
  `${JSON.stringify({ name: serverPkg.name, version: serverPkg.version, private: true }, null, 2)}\n`,
  'utf8'
);
copyFile(
  path.join(SERVER_DIR, 'src', 'version.json'),
  path.join(OUT_DIR, 'src', 'version.json')
);

// 4. Copie minimale du module natif `sqlite3` (uniquement les fichiers chargés à l'exécution,
//    sans les sources C++, archives .tar.gz ni outils de compilation prebuild-install/tar).
const sqlitePkgPath = serverRequire.resolve('sqlite3/package.json');
const sqliteDir = path.dirname(sqlitePkgPath);
const sqliteRequire = createRequire(sqlitePkgPath);

const bindingsPkgPath = sqliteRequire.resolve('bindings/package.json');
const bindingsDir = path.dirname(bindingsPkgPath);
const bindingsRequire = createRequire(bindingsPkgPath);

const fileUriPkgPath = bindingsRequire.resolve('file-uri-to-path/package.json');
const fileUriDir = path.dirname(fileUriPkgPath);

const sqliteBinary = path.join(sqliteDir, 'build', 'Release', 'node_sqlite3.node');
if (!fs.existsSync(sqliteBinary)) {
  throw new Error(
    `[bundle-server] Binaire natif SQLite introuvable : ${sqliteBinary}. Lancez 'npm ci --prefix server'.`
  );
}

const runtimeCopies = [
  [sqlitePkgPath, path.join(OUT_DIR, 'node_modules', 'sqlite3', 'package.json')],
  [path.join(sqliteDir, 'lib', 'sqlite3.js'), path.join(OUT_DIR, 'node_modules', 'sqlite3', 'lib', 'sqlite3.js')],
  [path.join(sqliteDir, 'lib', 'sqlite3-binding.js'), path.join(OUT_DIR, 'node_modules', 'sqlite3', 'lib', 'sqlite3-binding.js')],
  [path.join(sqliteDir, 'lib', 'trace.js'), path.join(OUT_DIR, 'node_modules', 'sqlite3', 'lib', 'trace.js')],
  [sqliteBinary, path.join(OUT_DIR, 'node_modules', 'sqlite3', 'build', 'Release', 'node_sqlite3.node')],
  [bindingsPkgPath, path.join(OUT_DIR, 'node_modules', 'bindings', 'package.json')],
  [path.join(bindingsDir, 'bindings.js'), path.join(OUT_DIR, 'node_modules', 'bindings', 'bindings.js')],
  [fileUriPkgPath, path.join(OUT_DIR, 'node_modules', 'file-uri-to-path', 'package.json')],
  [path.join(fileUriDir, 'index.js'), path.join(OUT_DIR, 'node_modules', 'file-uri-to-path', 'index.js')],
];

for (const [src, dest] of runtimeCopies) {
  copyFile(src, dest);
}

const totalFiles = countFiles(OUT_DIR);
const bundleSizeKb = Math.round(fs.statSync(path.join(OUT_DIR, 'src', 'index.js')).size / 1024);
console.log(
  `[bundle-server] Terminé : ${totalFiles} fichiers au total (serveur compilé : ${bundleSizeKb} Ko).`
);
