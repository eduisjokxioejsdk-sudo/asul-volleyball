// ============================================================================
// Test de rendu : la page de codage d'un match se rend-elle sans planter ?
//
// C'est le contrôle qui manquait : une erreur au rendu (valeur utilisée avant
// sa déclaration, composant non importé…) produit un ÉCRAN NOIR, invisible pour
// la compilation. Ici, la page est réellement rendue hors navigateur (Vite en
// mode SSR), avec un routeur en mémoire et un faux serveur d'API.
//
// Exécution : node client/scripts/render-smoke.mjs
// ============================================================================

import { createServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const CLIENT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${label} ${detail}`);
  }
}

// --- Environnement minimal du navigateur -----------------------------------
const noop = () => {};
const store = new Map();
globalThis.window = globalThis.window || {};
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.window.addEventListener = noop;
globalThis.window.removeEventListener = noop;
globalThis.window.location = globalThis.window.location || { href: 'http://localhost/', origin: 'http://localhost' };
globalThis.window.matchMedia = () => ({ matches: false, addEventListener: noop, removeEventListener: noop });
globalThis.window.confirm = () => false;
globalThis.document = globalThis.document || { addEventListener: noop, removeEventListener: noop };
globalThis.SVGElement = globalThis.SVGElement || class SVGElement {};
globalThis.HTMLElement = globalThis.HTMLElement || class HTMLElement {};

const vite = await createServer({
  root: CLIENT_DIR,
  logLevel: 'error',
  server: { middlewareMode: true },
  appType: 'custom',
});

/** Rend une page et renvoie l'erreur éventuelle. */
async function renderRoute(modulePath, exportName, props = {}, route = '/datavolley/1') {
  const mod = await vite.ssrLoadModule(modulePath);
  const Page = mod[exportName] || mod.default;

  const element = React.createElement(
    MemoryRouter,
    { initialEntries: [route] },
    React.createElement(
      Routes,
      null,
      React.createElement(Route, { path: '/datavolley/:id', element: React.createElement(Page, props) })
    )
  );

  try {
    const html = renderToString(element);
    return { html, error: null };
  } catch (err) {
    return { html: '', error: err };
  }
}

console.log('\n== Rendu de la page de codage d’un match ==');
const page = await renderRoute('/src/pages/DataVolleyDashboard.jsx', 'default', {
  user: { email: 'coach@asul.test', name: 'Coach' },
  onLogout: () => {},
});
check(
  'la page se rend sans erreur',
  page.error === null,
  page.error ? `${page.error.name}: ${page.error.message}` : ''
);
if (page.error) {
  console.log(page.error.stack?.split('\n').slice(0, 6).join('\n'));
}
check('la page affiche quelque chose', page.html.length > 0, `${page.html.length} caractères`);
check(
  'le chargement est affiché (aucun écran noir)',
  /Chargement du codage|app-loading/.test(page.html),
  page.html.slice(0, 200)
);

console.log('\n== Rendu de l’accueil ==');
const home = await renderRoute('/src/pages/Dashboard.jsx', 'default', { user: { email: 'coach@asul.test' } });
check('l’accueil se rend sans erreur', home.error === null, home.error ? home.error.message : '');
check('l’accueil affiche du contenu', home.html.length > 0);

console.log('\n== Rendu des composants des modes ==');
for (const [file, name, props] of [
  ['/src/components/DvModeBar.jsx', 'default', { mode: 'saisie', onMode: noop }],
  ['/src/components/DvFilterPanel.jsx', 'default', { filters: {}, onFilters: noop, options: {} }],
  ['/src/components/DvCodeList.jsx', 'default', { rallies: [] }],
  ['/src/components/DvRotationWindow.jsx', 'default', { state: { setNumber: 1 }, team1: 'ASUL', team2: 'Nantes' }],
  ['/src/components/DvCommandWindow.jsx', 'default', { open: true, onClose: noop, onSubmit: noop }],
  ['/src/components/DvConsultationPane.jsx', 'default', { points: [], segments: [], filters: {}, onFilters: noop }],
  ['/src/components/DvCorrectionPane.jsx', 'default', { actions: [], rallies: [], sync: {} }],
]) {
  const mod = await vite.ssrLoadModule(file);
  const Comp = mod[name] || mod.default;
  try {
    const html = renderToString(React.createElement(Comp, props));
    check(`${path.basename(file)} se rend`, html.length > 0);
  } catch (err) {
    check(`${path.basename(file)} se rend`, false, `${err.name}: ${err.message}`);
  }
}

console.log('\n== Menus d’import vidéo (CAM 1 / CAM 2) ==');
{
  const mod = await vite.ssrLoadModule('/src/pages/DataVolleyMatchesPage.jsx');
  const Block = mod.CameraUploadBlock;
  const base = { title: 'CAM 1 — Vue principale', youtubeUrl: '', onYoutubeUrl: noop };

  const html = renderToString(React.createElement(Block, base));
  check('le menu caméra ne propose que YouTube', /▶ YOUTUBE/.test(html) && !/Fichier MP4/.test(html));
  check(
    'seul le champ de lien YouTube est affiché',
    /type="url"/.test(html) && !/type="file"/.test(html)
  );
}

console.log('\n== Rendu du cumul vidéo multi-matchs ==');
{
  const mod = await vite.ssrLoadModule('/src/pages/VideoMultiMatchPage.jsx');
  const Page = mod.default;
  try {
    const html = renderToString(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(Page, { user: { email: 'coach@asul.test', name: 'Coach' }, onLogout: noop })
      )
    );
    check('la page de cumul vidéo se rend sans erreur', html.length > 0);
    check('le chargement des matchs est affiché', /Chargement des matchs/.test(html), html.slice(0, 200));
  } catch (err) {
    check('la page de cumul vidéo se rend sans erreur', false, `${err.name}: ${err.message}`);
  }
}

console.log('\n== Rendu du Centre Vidéo en mode cumul ==');
{
  const mod = await vite.ssrLoadModule('/src/pages/VideoCenterPage.jsx');
  const Page = mod.default;
  try {
    const html = renderToString(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/video-center?multi=1,2&team=ASUL'] },
        React.createElement(Page, {
          user: { email: 'coach@asul.test', name: 'Coach' },
          onLogout: noop,
        })
      )
    );
    check('le Centre Vidéo en cumul se rend sans erreur', html.length > 0);
    check(
      'l’écran de chargement du cumul est affiché',
      /Chargement de la consultation cumulée/.test(html),
      html.slice(0, 200)
    );
  } catch (err) {
    check('le Centre Vidéo en cumul se rend sans erreur', false, `${err.name}: ${err.message}`);
  }
}

console.log('\n== Rendu de la liste des matchs ==');
{
  const matches = await renderRoute('/src/pages/DataVolleyMatchesPage.jsx', 'default', {
    user: { email: 'coach@asul.test', name: 'Coach' },
    onLogout: noop,
  });
  check(
    'la liste des matchs se rend sans erreur',
    matches.error === null,
    matches.error ? `${matches.error.name}: ${matches.error.message}` : ''
  );
  check('la liste des matchs affiche du contenu', matches.html.length > 0);
}

console.log('\n== Rendu de la page Équipes ==');
{
  const teamsPage = await renderRoute('/src/pages/TeamsPage.jsx', 'default', {
    user: { email: 'coach@asul.test', name: 'Coach' },
    onLogout: noop,
  });
  check(
    'la page Équipes se rend sans erreur',
    teamsPage.error === null,
    teamsPage.error ? `${teamsPage.error.name}: ${teamsPage.error.message}` : ''
  );
  check('la page Équipes affiche du contenu', teamsPage.html.length > 0);
}

// --- Lecteur vidéo : démarrage immédiat --------------------------------------
console.log('\n== Lecteur vidéo (démarrage immédiat) ==');
{
  const mod = await vite.ssrLoadModule('/src/components/SmartVideoPlayer.jsx');
  const Player = mod.default;
  const playsItself = (html) => /<video[^>]*\bautoplay\b/.test(html);

  const withAuto = renderToString(
    React.createElement(Player, { src: 'http://localhost:3001/uploads/video.mp4', autoPlay: true })
  );
  check('un fichier local démarre tout seul', playsItself(withAuto), withAuto.slice(0, 200));

  const withoutAuto = renderToString(
    React.createElement(Player, { src: 'http://localhost:3001/uploads/video.mp4' })
  );
  check('sans autoPlay, le fichier reste en pause', !playsItself(withoutAuto), withoutAuto.slice(0, 200));

  const youtube = renderToString(
    React.createElement(Player, { youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ', autoPlay: true })
  );
  check('un lien YouTube se rend sans erreur', youtube.length > 0, youtube.slice(0, 200));
}

// --- Menu des fenêtres : profils de disposition ------------------------------
console.log('\n== Profils de fenêtres ==');
{
  const mod = await vite.ssrLoadModule('/src/components/PanelsMenu.jsx');
  const Menu = mod.default;
  try {
    const html = renderToString(
      React.createElement(Menu, {
        layout: { video: { x: 0, y: 0, w: 600, h: 340, open: true }, console: { x: 0, y: 350, w: 600, h: 300, open: true } },
        onToggle: noop,
        onSetMany: noop,
        onReset: noop,
        profiles: [{ id: 'p1', name: 'Saisie club', layout: {} }],
        onSaveProfile: () => ({ id: 'p1', name: 'Saisie club' }),
        onApplyProfile: noop,
        onDeleteProfile: noop,
        initialOpen: true,
      })
    );
    check('le menu rend la section « Profils de fenêtres »', /Profils de fenêtres/.test(html));
    check('le profil enregistré est proposé', /Saisie club/.test(html));
    check('les boutons Appliquer / Enregistrer sont présents', /Appliquer/.test(html) && /Enregistrer/.test(html));
  } catch (err) {
    check('le menu rend la section « Profils de fenêtres »', false, `${err.name}: ${err.message}`);
  }
}

// --- Liste des codes en accordéon : 60 points / 200 actions -----------------
console.log('\n== Liste des codes : 60 points, 200 actions ==');
const { makeAction, groupActionsIntoRallies } = await vite.ssrLoadModule('/src/utils/datavolley.js');
const pad = (n) => String(n).padStart(2, '0');
const listActions = [];
for (let p = 1; p <= 60; p += 1) {
  const long = p <= 20; // 20 points à 4 actions + 40 points à 3 actions = 200
  const codes = long
    ? ['*01S5', 'a02R1+', 'a03D6', `a04A${(p % 9) + 1}${((p + 1) % 9) + 1}#`]
    : ['*01S5', 'a02R1+', `a03A${(p % 9) + 1}${((p + 1) % 9) + 1}#`];
  for (const code of codes) {
    const a = makeAction(code.replace('01', pad((p % 20) + 1)), p * 10 + listActions.length);
    listActions.push(a);
  }
}
const smokeRallies = groupActionsIntoRallies(listActions);
check('200 actions construites', listActions.length === 200, `${listActions.length}`);
check('60 points construits', smokeRallies.length === 60, `${smokeRallies.length}`);
{
  const mod = await vite.ssrLoadModule('/src/components/DvCodeList.jsx');
  const Comp = mod.default;
  try {
    const html = renderToString(
      React.createElement(Comp, {
        rallies: smokeRallies,
        mode: 'consultation',
        activeIndex: listActions[150].action_index,
        issues: [],
        onEditCode: noop,
      })
    );
    check('DvCodeList (60 points) se rend', html.length > 0 && (html.match(/dvc-point\b/g) || []).length >= 60);
    check('l’en-tête résume le point (actions + badge)', /Point/.test(html) && /action/.test(html) && /dvc-badge/.test(html));
    check('la barre d’outils est présente', /Tout replier/.test(html) && /Tout déplier/.test(html));
    check('l’édition par double-clic est annoncée', /Double-clic sur une action/.test(html));
  } catch (err) {
    check('DvCodeList (60 points) se rend', false, `${err.name}: ${err.message}`);
  }
}

// --- Directions : terrain à 2 clics -----------------------------------------
console.log('\n== Directions d’attaque ==');
{
  const mod = await vite.ssrLoadModule('/src/components/AttackCourt.jsx');
  const Map = mod.DirectionMap;
  try {
    const mapHtml = renderToString(
      React.createElement(Map, {
        rows: [
          { key: '4 → 5', start: '4', end: '5', total: 3 },
          { key: '2 → 1', start: '2', end: '1', total: 1 },
        ],
      })
    );
    check('DirectionMap se rend', /4 → 5|direction/.test(mapHtml) && /FILET/.test(mapHtml));
  } catch (err) {
    check('DirectionMap se rend', false, `${err.name}: ${err.message}`);
  }

  // Fenêtre séparée : terrain complet, trajectoire + historique transparent.
  const Full = (await vite.ssrLoadModule('/src/components/AttackDirectionCourt.jsx')).default;
  try {
    const html = renderToString(
      React.createElement(Full, {
        startZone: '4',
        endZone: '5',
        side: 'home',
        playerLabel: 'n°07',
        history: [
          { start: '4', end: '5' },
          { start: '2', end: '1' },
        ],
        onChange: noop,
      })
    );
    check('AttackDirectionCourt se rend', /adc-court/.test(html) && /DIRECTION D’ATTAQUE/.test(html));
    check('la trajectoire et l’historique sont dessinés', /markerEnd|marker-end/.test(html) && /4/.test(html));
    check('aucun type d’attaque demandé', !/feinte|continuité|faute/i.test(html));
  } catch (err) {
    check('AttackDirectionCourt se rend', false, `${err.name}: ${err.message}`);
  }
}

// --- Menu d'analyse : toutes les fenêtres ----------------------------------
console.log('\n== Menu des fenêtres d’analyse ==');
{
  const mod = await vite.ssrLoadModule('/src/components/DvAnalysisPane.jsx');
  const windows = [
    ...['Synthèse', 'Service', 'Réception', 'Attaque', 'Combinaisons', 'Contre', 'Défense / Passe', 'Zones', 'Situations', 'Rotations', 'Classements', 'Par set', 'Joueurs', 'Directions'].map(
      (label, i) => ({ key: `w${i}`, label })
    ),
    { key: 'points', label: 'Points' },
    { key: 'distribution', label: 'Distribution' },
  ];
  try {
    const html = renderToString(React.createElement(mod.DvAnalysisMenu, { windows, windowKey: 'w0', onWindow: noop }));
    check('DvAnalysisMenu expose toutes les fenêtres', windows.every((w) => html.includes(w.label)));
  } catch (err) {
    check('DvAnalysisMenu expose toutes les fenêtres', false, `${err.name}: ${err.message}`);
  }
}

// --- Rapport complet : CHAQUE fenêtre (ce qui manquait en 3.0.0) -------------
console.log('\n== Rapport : chaque fenêtre d’analyse ==');
{
  const { computeScouting } = await vite.ssrLoadModule('/src/utils/scouting.js');
  const mod = await vite.ssrLoadModule('/src/components/MatchReportFull.jsx');
  const Report = mod.default;
  const report = computeScouting({
    actions: listActions,
    homeConfig: { roster: [1, 2, 3, 4, 5, 6].map((n) => ({ number: n, name: `Joueur ${n}`, role: 'universal' })), libero: 6 },
    awayConfig: { roster: [1, 2, 3, 4, 5, 6].map((n) => ({ number: n, name: `Visiteur ${n}`, role: 'universal' })), libero: 6 },
    homeName: 'ASUL',
    awayName: 'Nantes',
  });
  check('le rapport se calcule', report.actionCount > 0, `${report.actionCount}`);
  for (const t of mod.REPORT_TABS) {
    try {
      const html = renderToString(
        React.createElement(Report, {
          report,
          tab: t.key,
          onTab: noop,
          hideTabs: true,
          rawActions: listActions,
        })
      );
      check(`fenêtre « ${t.label} » se rend`, html.length > 0, `${html.length} caractères`);
    } catch (err) {
      check(`fenêtre « ${t.label} » se rend`, false, `${err.name}: ${err.message}`);
    }
  }
  check('la fenêtre Directions affiche un agrégat « → »', (() => {
    const html = renderToString(
      React.createElement(Report, { report, tab: 'directions', onTab: noop, hideTabs: true, rawActions: listActions })
    );
    return html.includes('→') && html.includes('dirc-table');
  })());
}

console.log('\n== Barre des modes : Paramètres ==');
{
  const mod = await vite.ssrLoadModule('/src/components/DvModeBar.jsx');
  const ModeBar = mod.default;
  const html = renderToString(
    React.createElement(ModeBar, {
      mode: 'saisie',
      onMode: noop,
      onSettings: noop,
      settingsOpen: true,
    })
  );
  check('aucun onglet de mode actif quand Paramètres est ouvert', !/dvm-btn active/.test(html));
  check('le bouton Paramètres est actif', /dvm-btn dvm-settings active/.test(html));
}

console.log('\n== Fenêtre Six & rôles ==');
{
  const mod = await vite.ssrLoadModule('/src/components/LineupEditor.jsx');
  const Editor = mod.default;
  const html = renderToString(
    React.createElement(Editor, {
      title: 'ASUL',
      lineup: { P1: 4, P2: 7, P3: 9, P4: 12, P5: 2, P6: 5 },
      config: {
        roster: [
          { number: 4, name: 'Passeur', role: 'setter' },
          { number: 7, name: 'Central', role: 'middle' },
          { number: 9, name: 'Pointu', role: 'opposite' },
        ],
        libero: 12,
        liberoFor: 7,
      },
      onLineupChange: noop,
      onConfigChange: noop,
      showAutoSix: false,
      showLiberoFor: false,
    })
  );
  check('le bouton Six automatique est masqué', !/Six automatique/.test(html));
  check('les boutons Lib par joueur sont masqués', !/>\s*Lib\s*</.test(html));
  check('la ligne libéro propose le joueur remplacé', /remplace/.test(html));
  check('le rôle du passeur est affiché', /Passeur|PAS|setter/.test(html));
}

console.log('\n== Distribution d’un match : Analyse (complet) & Banc (synthèse) ==');
{
  const engine = await vite.ssrLoadModule('/src/utils/excelDistributionEngine.js');
  let distUid = 0;
  const mk = (team, n, action, extra = {}) => ({
    uid: `t${(distUid += 1)}`,
    action_index: distUid,
    team,
    player_number: n,
    action,
    ...extra,
  });
  const distActions = [
    // Rallye 1 : réception ASUL puis attaque en zone 4 (K1 / side-out).
    mk('away', 1, 'S', { type: 'M', evaluation: '#' }),
    mk('home', 5, 'R', { evaluation: '#', end_zone: '3' }),
    mk('home', 7, 'E', { call: 'K1', evaluation: '#' }),
    mk('home', 9, 'A', { start_zone: '4', evaluation: '#' }),
    // Rallye 2 : défense ASUL puis attaque au centre (K2 / transition).
    mk('home', 1, 'S', { type: 'M', evaluation: '+' }),
    mk('away', 5, 'R', { evaluation: '+' }),
    mk('away', 2, 'E', { call: 'K1', evaluation: '+' }),
    mk('away', 11, 'A', { start_zone: '2', evaluation: '+' }),
    mk('home', 4, 'D', { evaluation: '+' }),
    mk('home', 7, 'E', { call: 'K1', evaluation: '#' }),
    mk('home', 10, 'A', { start_zone: '3', evaluation: '#', combo: 'X1' }),
  ];
  const distVideo = { id: 42, title: 'ASUL - Nantes', team1_name: 'ASUL', team2_name: 'Nantes' };
  const distSetups = {
    1: {
      first_server: 'team1',
      home_setter_pos: 'P1',
      away_setter_pos: 'P1',
      home_lineup: { P1: 7, P2: 9, P3: 10, P4: 5, P5: 4, P6: 1 },
      away_lineup: { P1: 2, P2: 11, P3: 12, P4: 5, P5: 6, P6: 1 },
    },
  };
  const distRoster = [
    { number: 7, name: 'Passeur', role: 'setter' },
    { number: 9, name: 'Pointu', role: 'opposite' },
    { number: 10, name: 'Central', role: 'middle' },
  ];

  const possessions = engine.extractPossessionsFromMatches(
    [{ video: distVideo, actions: distActions, setups: distSetups, events: [], players: distRoster }],
    'ASUL'
  );
  check('les possessions du match sont extraites', possessions.length === 2, `${possessions.length}`);
  check(
    'passeur et rotation identifiés',
    possessions.length === 2 && possessions.every((p) => p.setterNumber === '7' && p.rotation === 1)
  );
  check(
    'phases K1 et K2 séparées',
    possessions.length === 2 && possessions[0].serviceType !== 'C' && possessions[1].serviceType === 'C'
  );

  const distReport = engine.computeExcelDistributionReport(possessions, {
    setterFilter: 'ALL',
    phaseFilter: 'ALL',
  });
  check('le rapport couvre toutes les possessions', distReport.globalCourt.totalActions === possessions.length);
  check(
    'deux zones de distribution distinctes',
    distReport.globalCourt.boxes['EN 4'].q === 1 && distReport.globalCourt.boxes['FIX AV'].q === 1
  );

  const distMod = await vite.ssrLoadModule('/src/components/MatchDistributionPanel.jsx');
  try {
    const html = renderToString(React.createElement(distMod.DistributionSynthesis, { report: distReport }));
    check('la synthèse banc se rend', /Répartition par zone/.test(html) && /Poste 4/.test(html));
  } catch (err) {
    check('la synthèse banc se rend', false, `${err.name}: ${err.message}`);
  }
  try {
    const html = renderToString(
      React.createElement(distMod.default, {
        variant: 'full',
        video: distVideo,
        actions: distActions,
        setups: distSetups,
        events: [],
        homeConfig: { roster: distRoster, libero: null },
        awayConfig: { roster: [], libero: null },
        team1: 'ASUL',
        team2: 'Nantes',
      })
    );
    check(
      'le rapport complet (identique à l’onglet Distribution) se rend',
      /Distribution du passeur/.test(html) && /Distribution par Rotation/.test(html)
    );
  } catch (err) {
    check('le rapport complet (identique à l’onglet Distribution) se rend', false, `${err.name}: ${err.message}`);
  }
  try {
    const tabletMod = await vite.ssrLoadModule('/src/components/LiveCoachTablet.jsx');
    const html = renderToString(
      React.createElement(tabletMod.default, {
        team1: 'ASUL',
        team2: 'Nantes',
        boardState: {
          currentSet: 1,
          homeSetterPos: 'P1',
          awaySetterPos: 'P1',
          homeLineup: { P1: 7, P2: 9, P3: 10, P4: 5, P5: 4, P6: 1 },
          awayLineup: { P1: 2, P2: 11, P3: 12, P4: 5, P5: 6, P6: 1 },
        },
        scouting: null,
        actions: distActions,
        rallies: [],
        setups: distSetups,
        setterNumbers: { home: 7, away: 2 },
        homeConfig: { roster: distRoster, libero: null },
        awayConfig: { roster: [], libero: null },
        video: distVideo,
        events: [],
      })
    );
    check('le mode Banc affiche la synthèse distribution', /Synthèse distribution/.test(html));
  } catch (err) {
    check('le mode Banc affiche la synthèse distribution', false, `${err.name}: ${err.message}`);
  }
}

console.log('\n== Fiches de trajectoires (terrain, consultation et annotation) ==');
{
  const courtMod = await vite.ssrLoadModule('/src/components/TrajectoryCourt.jsx');
  const TrajectoryCourt = courtMod.default;
  const sampleShots = [
    { id: 1, team_side: 'home', player_number: 4, kind: 'attack', start: { x: 72, y: 20 }, end: { x: 145, y: 28 }, result: 'point' },
    { id: 2, team_side: 'home', player_number: 4, kind: 'attack', start: { x: 76, y: 24 }, end: { x: 152, y: 74 }, result: 'feinte_continuite' },
  ];
  try {
    const courtHtml = renderToString(
      React.createElement(TrajectoryCourt, {
        player: { number: 4, name: 'Attaquant', role: 'outside' },
        shots: sampleShots,
        kind: 'attack',
        teams: { left: 'ASUL', right: 'Narbonne' },
        onComplete: noop,
        onRemoveLast: noop,
        onRegroup: noop,
        onDeleteShots: noop,
      })
    );
    check('TrajectoryCourt en annotation se rend avec zones de sélection', /tj-court-svg/.test(courtHtml) && /tj-shot-hit/.test(courtHtml));
    check('TrajectoryCourt affiche les 7 zones transparentes de départ d’attaque', /tj-attack-start-zones/.test(courtHtml) && /data-start-zone="fixe_avant"/.test(courtHtml) && /data-start-zone="decalee"/.test(courtHtml));
    check('TrajectoryCourt trace la feinte en arc de cercle (Q)', /d="M [^"]* Q /.test(courtHtml) && /\(Feinte\)/.test(courtHtml));

    const consultCourtHtml = renderToString(
      React.createElement(TrajectoryCourt, {
        player: { number: 4, name: 'Attaquant', role: 'outside' },
        shots: sampleShots,
        kind: 'attack',
        teams: { left: 'ASUL', right: 'Narbonne' },
        onRegroup: noop,
        onDeleteShots: noop,
        readOnly: true,
      })
    );
    check('TrajectoryCourt en consultation se rend avec sélection active', /selectable/.test(consultCourtHtml) && /tj-shot-hit/.test(consultCourtHtml));

    const heatmapCourtHtml = renderToString(
      React.createElement(TrajectoryCourt, {
        player: { number: 4, name: 'Attaquant', role: 'outside' },
        shots: sampleShots,
        kind: 'attack',
        displayMode: 'heatmap',
        teams: { left: 'ASUL', right: 'Narbonne' },
        readOnly: true,
      })
    );
    check('TrajectoryCourt en mode HeatMap se rend avec couche thermique', /tj-heatmap-layer/.test(heatmapCourtHtml) && /HEATMAP/.test(heatmapCourtHtml));
  } catch (err) {
    check('TrajectoryCourt se rend sans erreur', false, `${err.name}: ${err.message}`);
  }

  for (const [pageFile, routePattern, initialUrl] of [
    ['/src/pages/TrajectoryDashboard.jsx', '/trajectories/:id', '/trajectories/1'],
    ['/src/pages/TrajectoryView.jsx', '/trajectories/:id/consult', '/trajectories/1/consult'],
  ]) {
    const mod = await vite.ssrLoadModule(pageFile);
    const Page = mod.default;
    try {
      const html = renderToString(
        React.createElement(
          MemoryRouter,
          { initialEntries: [initialUrl] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: routePattern,
              element: React.createElement(Page, { user: { email: 'coach@asul.test', name: 'Coach' } }),
            })
          )
        )
      );
      check(`${path.basename(pageFile)} se rend sans erreur`, html.length > 0);
    } catch (err) {
      check(`${path.basename(pageFile)} se rend sans erreur`, false, `${err.name}: ${err.message}`);
    }
  }
}

await vite.close();
console.log(failures === 0 ? '\nTOUT EST OK\n' : `\n${failures} ÉCHEC(S)\n`);
process.exit(failures === 0 ? 0 : 1);