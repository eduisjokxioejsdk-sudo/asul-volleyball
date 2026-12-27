// ============================================================================
// Contrôle du paquet Electron après copie des fichiers (hook `afterPack`).
//
// Pourquoi ce garde-fou : electron-builder ignore SILENCIEUSEMENT une source
// `extraResources` absente. Ici, le build ÉCHOUE avec la liste exacte des
// fichiers manquants : aucune version incomplète ne peut plus être publiée.
//
// Piège vérifié en CI : electron-builder refuse de copier un dossier
// `node_modules` situé à la racine de la source copiée. C'est pourquoi le
// payload du serveur est rangé sous `server/` (voir scripts/bundle-server.mjs)
// et que le binaire SQLite est contrôlé ici à son emplacement final.
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

/** Fichiers/dossiers indispensables dans <appOutDir>/resources. */
function requiredResources(platform) {
  const isWin = platform === 'win32';
  return [
    ['serveur compilé (entrée)', path.join('server', 'src', 'index.js')],
    ['version du serveur', path.join('server', 'src', 'version.json')],
    ['serveur (package.json)', path.join('server', 'package.json')],
    ['module sauvegarde ZIP (archiver)', path.join('server', 'archiver.js')],
    [
      'binaire natif SQLite du serveur',
      path.join('server', 'node_modules', 'sqlite3', 'build', 'Release', 'node_sqlite3.node'),
    ],
    ['interface (index.html)', path.join('client', 'dist', 'index.html')],
    ['configuration Supabase pré-remplie', 'sync.json'],
    ['ffmpeg embarqué', path.join('ffmpeg', isWin ? 'ffmpeg.exe' : 'ffmpeg')],
  ];
}

module.exports = async function verifyPackage(context) {
  const platform = context.electronPlatformName || process.platform;
  const resourcesDir = path.join(context.appOutDir, 'resources');

  const missing = [];
  for (const [label, relative] of requiredResources(platform)) {
    const absolute = path.join(resourcesDir, relative);
    if (!fs.existsSync(absolute)) missing.push(`${label} : ${absolute}`);
  }

  if (missing.length) {
    throw new Error(
      'Paquet incomplet : le serveur Node embarqué (ou un fichier requis) est absent.\n' +
        'L’application installée ne pourrait pas démarrer.\n\n' +
        missing.map((line) => `  - ${line}`).join('\n') +
        '\n\nVérifiez `npm run bundle:server`, `electron-builder.yml` et que ' +
        'client/dist ainsi que desktop/resources/ffmpeg existent avant la construction.'
    );
  }

  const entryFile = path.join(resourcesDir, 'server', 'src', 'index.js');
  const entrySize = fs.statSync(entryFile).size;
  if (entrySize < 50 * 1024) {
    throw new Error(
      `Paquet incomplet : le bundle serveur (${entryFile}) ne pèse que ${entrySize} octets.`
    );
  }

  console.log(
    `[verify-package] Bundle serveur (${Math.round(entrySize / 1024)} Ko) + SQLite natif + interface + ffmpeg vérifiés.`
  );
};
