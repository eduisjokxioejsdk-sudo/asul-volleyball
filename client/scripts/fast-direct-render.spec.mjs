// Rendu hors navigateur des écrans Fast Direct : détecte les erreurs qui
// n'apparaissent qu'à l'exécution (composant, hook, prop ou état initial).
// Exécution : node client/scripts/fast-direct-render.spec.mjs
import { createServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

const CLIENT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const noop = () => {};
const store = new Map();
globalThis.window = globalThis.window || {};
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
};
globalThis.window.addEventListener = noop;
globalThis.window.removeEventListener = noop;
globalThis.window.location = globalThis.window.location || {
  href: 'http://localhost/',
  origin: 'http://localhost',
};
globalThis.document = globalThis.document || { addEventListener: noop, removeEventListener: noop };

let failures = 0;
function check(label, condition, details = '') {
  if (condition) console.log(`ok   ${label}`);
  else {
    failures += 1;
    console.error(`FAIL ${label}${details ? ` — ${details}` : ''}`);
  }
}

const vite = await createServer({
  root: CLIENT_DIR,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
});

const session = {
  id: 'fd_render',
  name: 'ASUL vs Nantes',
  team1_name: 'ASUL',
  team2_name: 'Nantes',
  join_code: 'ABC234',
  session_kind: 'fast_direct',
};

const state = {
  rows: [
    {
      uid: 'r1',
      match: 'ASUL',
      rotation: '1',
      setter: '6',
      service: 'S',
      zoneR: '5',
      qualiteR: '#',
      zoneP: '3',
      baseOff: '1',
      distribP: '4',
      joueur: '1',
      resAtt: '#',
    },
  ],
  matchList: ['ASUL'],
  setterList: [{ code: '6', name: 'PAUL' }],
  sheetConfigs: [{ id: 'S6', title: 'PAUL', setter: '6', matches: ['ASUL'] }],
  teamLineup: {},
  revision: 3,
};

try {
  const tabletSaisie = (await vite.ssrLoadModule('/src/features/fast-direct/components/TabletSaisieView.jsx')).default;
  const tabletHtml = renderToString(
    React.createElement(tabletSaisie, {
      rows: state.rows,
      allMatches: state.matchList,
      allSetters: state.setterList,
      sheetConfigs: state.sheetConfigs,
      onAddRow: noop,
      onUpdateRow: noop,
      onDeleteRow: noop,
      onUndoLast: noop,
      onAddMatch: noop,
      onDeleteMatch: noop,
      onRenameMatch: noop,
      onAddSetter: noop,
      onDeleteSetter: noop,
      onCreateSheet: noop,
      onRequestBlankReset: noop,
    })
  );
  check(
    'TabletSaisieView identique à pancake-distribution (4 étapes dont Position P1..P6)',
    tabletHtml.includes('Position') &&
      tabletHtml.includes('Étape 1 / 4') &&
      tabletHtml.includes('Quelle POSITION (Rotation)') &&
      tabletHtml.includes('Passeur en zone')
  );

  const workspace = (await vite.ssrLoadModule('/src/features/fast-direct/FastDirectWorkspace.jsx')).default;
  const workspaceHtml = renderToString(
    React.createElement(MemoryRouter, null, React.createElement(workspace, {
      session,
      user: { id: 1, name: 'Test' },
      initialData: {
        rows: [],
        matchList: ['ASUL'],
        setterList: [{ code: '6', name: 'PAUL' }],
        sheetConfigs: [],
        teamLineup: {},
      },
    }))
  );
  check(
    'espace distribution rendu',
    workspaceHtml.includes('Fast Direct') &&
      workspaceHtml.includes('Exporter Excel') &&
      workspaceHtml.includes('ABC234')
  );

  const unified = (await vite.ssrLoadModule('/src/features/fast-direct/UnifiedDirectWorkspace.jsx')).default;
  const unifiedStatsHtml = renderToString(
    React.createElement(MemoryRouter, null, React.createElement(unified, {
      session,
      user: { id: 1, name: 'Test' },
      initialData: {
        rows: [],
        matchList: ['ASUL'],
        setterList: [{ code: '6', name: 'PAUL' }],
        sheetConfigs: [],
        teamLineup: {},
      },
      deviceRole: 'stats',
    }))
  );
  check(
    'workspace Direct unique avec les 5 onglets',
    ['Match live', 'Distribution', 'Banc', 'Tableaux', 'Comparatif'].every((label) =>
      unifiedStatsHtml.includes(label)
    ) &&
      !unifiedStatsHtml.includes('Caméra') &&
      !unifiedStatsHtml.includes('Stats en direct avancées')
  );

  const statsPane = (await vite.ssrLoadModule('/src/features/fast-direct/components/FastDirectStatsPane.jsx')).default;
  const statsPaneLiveHtml = renderToString(
    React.createElement(statsPane, { session, readOnly: false, active: true, inputOnly: true })
  );
  check(
    'saisie Match live isolée dans le Direct',
    statsPaneLiveHtml.includes('mode=input&amp;session=fd_render')
  );

  const linksModule = await vite.ssrLoadModule(
    '/src/features/fast-direct/components/FastDirectJoinLinks.jsx'
  );
  check(
    'adresse LAN préférée à localhost',
    linksModule.resolveInviteBase('http://localhost:3001', 'http://192.168.1.42:3001') ===
      'http://192.168.1.42:3001'
  );
  check(
    'liens des 2 appareils générés (stats, banc)',
    linksModule.buildFastDirectInviteUrl('http://192.168.1.42:3001', 'ABC234', 'stats') ===
      'http://192.168.1.42:3001/fast-direct/join/ABC234?role=stats' &&
      linksModule.buildFastDirectInviteUrl('http://192.168.1.42:3001', 'ABC234', 'bench') ===
        'http://192.168.1.42:3001/fast-direct/join/ABC234?role=bench'
  );
  check(
    'anciens alias distribution / viewer / camera normalisés',
    linksModule.normalizeFastDirectRole('distribution') === 'stats' &&
      linksModule.normalizeFastDirectRole('viewer') === 'bench' &&
      linksModule.normalizeFastDirectRole('camera') === 'bench'
  );

  const shareHtml = renderToString(
    React.createElement(MemoryRouter, null, React.createElement(linksModule.default, { session }))
  );
  check('code visible dans l’en-tête de distribution', shareHtml.includes('ABC234'));

  const home = (await vite.ssrLoadModule('/src/pages/FastDirectHomePage.jsx')).default;
  const homeHtml = renderToString(
    React.createElement(MemoryRouter, null, React.createElement(home, {
      user: { id: 1, name: 'Test' },
      onLogout: noop,
    }))
  );
  check(
    'accueil Direct rendu',
    homeHtml.includes('Direct') &&
      homeHtml.includes('Aucun code à saisir') &&
      !homeHtml.includes('placeholder="CODE"'),
    homeHtml.slice(0, 300)
  );

  const joinPage = (await vite.ssrLoadModule('/src/pages/FastDirectJoinPage.jsx')).default;
  const joinBenchHtml = renderToString(
    React.createElement(MemoryRouter, { initialEntries: ['/fast-direct/join/ABC234?role=bench'] },
      React.createElement(joinPage, { user: { id: 1, name: 'Test' } })
    )
  );
  const joinStatsHtml = renderToString(
    React.createElement(MemoryRouter, { initialEntries: ['/fast-direct/join/ABC234?role=stats'] },
      React.createElement(joinPage, { user: { id: 1, name: 'Test' } })
    )
  );
  check(
    'page de lien rendue avec les rôles bench et stats',
    joinBenchHtml.includes('Banc (Tablette)') &&
      joinStatsHtml.includes('Appareil Stats')
  );

  const pageModule = await vite.ssrLoadModule('/src/pages/FastDirectPage.jsx');
  const pageHtml = renderToString(
    React.createElement(MemoryRouter, null, React.createElement(pageModule.default, {
      user: { id: 1, name: 'Test' },
      onLogout: noop,
    }))
  );
  check('page de session rendue pendant le chargement', pageHtml.includes('Chargement de la session Direct'));
  check(
    'résolution des rôles et vues d’appareils',
    pageModule.resolveDeviceMode('statistician', 'bench') === 'bench' &&
      pageModule.resolveDeviceMode('stats', '') === 'stats' &&
      pageModule.resolveDeviceMode('bench', 'stats') === 'bench' &&
      pageModule.resolveDeviceMode('viewer', 'stats') === 'bench' &&
      pageModule.resolveDeviceMode('camera', 'stats') === 'bench'
  );

  const benchWorkspaceHtml = renderToString(
    React.createElement(MemoryRouter, null, React.createElement(unified, {
      session,
      user: { id: 1, name: 'Test' },
      initialData: {
        rows: [],
        matchList: ['ASUL'],
        setterList: [{ code: '6', name: 'PAUL' }],
        sheetConfigs: [],
        teamLineup: {},
      },
      deviceRole: 'bench',
    }))
  );
  check(
    'banc unifié en lecture seule avec 4 onglets de consultation',
    ['Distribution', 'Banc', 'Tableaux', 'Comparatif'].every((label) =>
      benchWorkspaceHtml.includes(label)
    ) &&
      !benchWorkspaceHtml.includes('Match live') &&
      benchWorkspaceHtml.includes('Lecture seule')
  );

  const statsPage = (await vite.ssrLoadModule('/src/pages/StatsFastDirectPage.jsx')).default;
  const statsHtml = renderToString(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(statsPage, { user: { id: 1, name: 'Test' }, onLogout: noop })
    )
  );
  check(
    'app Stats facile rendue en plein écran dans Pancake',
    statsHtml.includes('Stats facile') &&
      statsHtml.includes('stats-fast-direct/index.html?mode=input&amp;theme=dark') &&
      statsHtml.includes('stats-facile-iframe') &&
      statsHtml.includes('position:fixed') &&
      statsHtml.includes('100vw') &&
      statsHtml.includes('100vh') &&
      !statsHtml.includes('Ouvrir en plein écran')
  );

  const directHub = (await vite.ssrLoadModule('/src/pages/DirectHubPage.jsx')).default;
  const directHtml = renderToString(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/direct'] },
      React.createElement(directHub, { user: { id: 1, name: 'Test' }, onLogout: noop })
    )
  );
  check(
    'onglet Direct unique sans sélecteur de mode',
    directHtml.includes('pk-direct-grid') &&
      directHtml.includes('Sessions Direct') &&
      !directHtml.includes('mode-btn active') &&
      !directHtml.includes('Sessions en direct avancées')
  );
} catch (err) {
  failures += 1;
  console.error(err);
}

await vite.close();
console.log(`\n${failures === 0 ? 'Rendu Fast Direct validé.' : `${failures} rendu(s) en échec.`}`);
if (failures > 0) process.exit(1);
