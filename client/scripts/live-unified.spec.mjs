// Vérifie le Direct unifié : conversion des actions, comparatif par poste,
// alertes du banc, rapport vert et tableaux avancés.
// Exécution : node client/scripts/live-unified.spec.mjs
import { createServer } from 'vite';
import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToString } from 'react-dom/server';

const CLIENT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
function check(label, condition, details = '') {
  if (condition) console.log(`ok   ${label}`);
  else {
    failures += 1;
    console.error(`FAIL ${label}${details ? ` — ${details}` : ''}`);
  }
}

globalThis.window = globalThis.window || {};
globalThis.window.location = globalThis.window.location || { href: 'http://localhost/', origin: 'http://localhost' };
globalThis.window.addEventListener = () => {};
globalThis.window.removeEventListener = () => {};
globalThis.document = globalThis.document || { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = globalThis.localStorage || {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

const statsState = {
  players: [
    { id: 'p4', num: 4, first: 'Léa', name: 'Martin', role: 'outside', starter: true },
    { id: 'p7', num: 7, first: 'Nina', name: 'Durand', role: 'outside', starter: false },
    { id: 'p3', num: 3, first: 'Sacha', name: 'Petit', role: 'middle', starter: true },
    { id: 'p9', num: 9, first: 'Léo', name: 'Grand', role: 'setter', starter: true },
  ],
  opp: [{ id: 'o2', num: 2, first: 'Anna', name: 'Roche', role: 'outside', starter: true }],
  match: { us: 'ASUL', opp: 'Nantes', set: 1, scores: [{ u: 8, o: 5 }] },
  actions: [
    { id: 'a1', pid: 'p4', num: 4, k: 'R', r: 'R#', set: 1, ts: '2026-01-01T10:00:00Z', z: 'P6' },
    { id: 'a2', pid: 'p4', num: 4, k: 'R', r: 'R+', set: 1, ts: '2026-01-01T10:00:01Z', z: 'P6' },
    { id: 'a3', pid: 'p4', num: 4, k: 'R', r: 'R-', set: 1, ts: '2026-01-01T10:00:02Z', z: 'P6' },
    { id: 'a4', pid: 'p4', num: 4, k: 'ATT', r: 'ATT#', set: 1, ts: '2026-01-01T10:00:03Z', z: 'P4' },
    { id: 'a5', pid: 'p4', num: 4, k: 'ATT', r: 'ATT/', set: 1, ts: '2026-01-01T10:00:04Z', z: 'P4' },
    { id: 'a6', pid: 'p4', num: 4, k: 'ATT', r: 'ATT=', set: 1, ts: '2026-01-01T10:00:05Z', z: 'P4' },
    { id: 'a7', pid: 'p7', num: 7, k: 'ATT', r: 'ATT#', set: 1, ts: '2026-01-01T10:00:06Z', z: 'P4' },
    { id: 'a8', pid: 'p3', num: 3, k: 'C', r: 'C#', set: 1, ts: '2026-01-01T10:00:07Z', z: 'P3' },
    { id: 'a9', pid: 'p9', num: 9, k: 'D', r: 'D#', set: 1, ts: '2026-01-01T10:00:08Z', z: 'P1' },
    { id: 'a10', pid: 'p9', num: 9, k: 'S', r: 'S=', set: 1, ts: '2026-01-01T10:00:09Z', z: 'P1' },
    { id: 'a11', pid: 'p4', num: 4, k: 'DIV', r: 'DIV=', set: 1, ts: '2026-01-01T10:00:16Z', z: 'P4' },
    { id: 'a12', pid: 'p4', num: 4, k: 'DIV', r: 'DIV=', set: 1, ts: '2026-01-01T10:00:17Z', z: 'P4' },
  ],
  oact: [
    { id: 'o1', pid: 'o2', num: 2, k: 'ATT', r: 'ATT#', set: 1, ts: '2026-01-01T10:00:10Z', z: 'P2' },
    { id: 'o2', pid: 'o2', num: 2, k: 'ATT', r: 'ATT#', set: 1, ts: '2026-01-01T10:00:11Z', z: 'P2' },
    { id: 'o3', pid: 'o2', num: 2, k: 'ATT', r: 'ATT#', set: 1, ts: '2026-01-01T10:00:12Z', z: 'P2' },
    { id: 'o4', pid: 'o2', num: 2, k: 'R', r: 'R=', set: 1, ts: '2026-01-01T10:00:13Z', z: 'P6' },
    { id: 'o5', pid: 'o2', num: 2, k: 'R', r: 'R-', set: 1, ts: '2026-01-01T10:00:14Z', z: 'P6' },
    { id: 'o6', pid: 'o2', num: 2, k: 'R', r: 'R0', set: 1, ts: '2026-01-01T10:00:15Z', z: 'P6' },
  ],
};

const rows = [
  { uid: 'r1', match: 'ASUL', rotation: '1', setter: '9', service: 'F', zoneR: '6', qualiteR: '#', zoneP: '3', baseOff: '1', distribP: '5', joueur: '4', resAtt: '#' },
  { uid: 'r2', match: 'ASUL', rotation: '1', setter: '9', service: 'F', zoneR: '6', qualiteR: '+', zoneP: '8', baseOff: '1', distribP: '1', joueur: '3', resAtt: 'Err' },
  { uid: 'r3', match: 'ASUL', rotation: '4', setter: '9', service: 'C', zoneR: '5', qualiteR: '0', zoneP: '7', baseOff: '0', distribP: '10', joueur: '7', resAtt: '+' },
];

const vite = await createServer({
  root: CLIENT_DIR,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
});

try {
  const inputHtml = fs.readFileSync(
    path.join(CLIENT_DIR, 'public', 'stats-fast-direct', 'index.html'),
    'utf8'
  );
  let syntaxError = '';
  const inlineScripts = [...inputHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (match) => match[1]
  );
  inlineScripts.forEach((source, index) => {
    try {
      new Function(source);
    } catch (error) {
      syntaxError = `script ${index}: ${error.message}`;
    }
  });
  check(
    'saisie Match live isolée par le paramètre mode=input',
    inputHtml.includes('FD_INPUT') &&
      inputHtml.includes('fastSettings') &&
      inputHtml.includes('roleSelect') &&
      inputHtml.includes('Match &amp; joueurs')
  );
  check('scripts de la saisie tactile syntaxiquement valides', !syntaxError && inlineScripts.length >= 2, syntaxError);

  const domElements = new Map();
  const windowListeners = new Map();
  const element = () => ({ innerHTML: '', textContent: '', style: {}, dataset: {}, classList: { add() {} } });
  const sandbox = {
    console,
    URL,
    URLSearchParams,
    Blob,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    location: { search: '?mode=input&session=test', origin: 'http://localhost' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    navigator: { onLine: true },
    scrollY: 0,
    scrollTo: () => {},
    matchMedia: () => ({ matches: false }),
    document: {
      documentElement: { dataset: {} },
      body: { classList: { add: () => {} } },
      addEventListener: () => {},
      querySelector: (selector) => {
        if (!domElements.has(selector)) domElements.set(selector, element());
        return domElements.get(selector);
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.window.parent = { postMessage: () => {} };
  sandbox.window.addEventListener = (type, handler) => {
    if (!windowListeners.has(type)) windowListeners.set(type, []);
    windowListeners.get(type).push(handler);
  };
  sandbox.window.location = sandbox.location;
  vm.createContext(sandbox);
  let fastLiveHtml = '';
  let fastLiveError = '';
  try {
    vm.runInContext(inlineScripts[0], sandbox);
    fastLiveHtml = sandbox.fastUnified();
  } catch (error) {
    fastLiveError = error.stack || error.message;
  }
  check('nouvelle interface Match live exécutable', !fastLiveError && fastLiveHtml.includes('fdm-layout'), fastLiveError);
  check(
    'toutes les actions restent accessibles dans Match live',
    ['Service', 'Réception', 'Attaque', 'Bloc', 'Défense', 'Relance', 'Passe'].every(
      (label) => fastLiveHtml.includes(label)
    )
  );
  check('le joueur est conservé par défaut pour accélérer la saisie', vm.runInContext('ui.keep', sandbox) === true);
  check(
    'la saisie conserve joueurs des deux équipes, zones, résultats et historique',
    fastLiveHtml.includes('fdm-player') &&
      fastLiveHtml.includes('fdm-actions') &&
      fastLiveHtml.includes('fdm-zones') &&
      fastLiveHtml.includes('fdm-results') &&
      fastLiveHtml.includes('fdm-recent')
  );
  check(
    'les joueurs sont affichés un par ligne dans chaque équipe',
    inputHtml.includes('.fdm-players{display:grid;grid-template-columns:1fr;')
  );
  vm.runInContext("S.lineup = { 1: '7', 2: '3' }; applyLineup();", sandbox);
  const lineupMarkup = vm.runInContext('fdmLineup()', sandbox);
  check(
    'un six de départ modifiable est présent dans la saisie',
    lineupMarkup.includes('SIX DE DÉPART') &&
      (lineupMarkup.match(/data-f=lineup/g) || []).length === 6
  );
  const pinnedOrder = vm.runInContext(
    'S.players.slice(0, 2).map((p) => [p.num, p.starter])',
    sandbox
  );
  check(
    'le six de départ épingle et ordonne les joueurs saisis',
    pinnedOrder[0][0] === 7 && pinnedOrder[0][1] === true && pinnedOrder[1][0] === 3,
    JSON.stringify(pinnedOrder)
  );
  check(
    'Stats facile ouvre aussi la nouvelle saisie Match live',
    inputHtml.includes('||(!FD_MODE&&!FD_SESSION)')
  );

  const model = await vite.ssrLoadModule('/src/features/fast-direct/utils/liveModel.js');
  const bridge = await vite.ssrLoadModule('/src/features/fast-direct/utils/distributionBridge.js');

  check('poste R4 reconnu depuis outside', model.normalizePlayerRole('outside') === 'outside');
  check('poste français Libéro reconnu', model.normalizePlayerRole('Libéro') === 'libero');
  check(
    'rôles anglais et français fusionnés par numéro',
    model.buildTeamConfig(statsState.players, {
      players: [{ number: 4, name: 'Léa Martin', role: 'outside' }],
    }).roster.find((player) => player.number === 4).role === 'outside'
  );

  const actions = model.buildAdvancedActions(statsState);
  check('12 actions ASUL, 10 converties pour les tableaux avancés', actions.filter((action) => action.team === 'home').length === 10);
  check('une faute de service devient évaluation =', actions.find((action) => action.uid === 'home_a10')?.evaluation === '=');
  check('une défense devient compétence D', actions.find((action) => action.uid === 'home_a9')?.action === 'D');

  const players = model.buildPlayerStats(statsState, 'home', 1);
  const r4 = players.find((player) => player.number === 4);
  check('réception R4 : 3 ballons et 66,7 % positifs', r4.reception.total === 3 && r4.reception.positivePct === 66.7);
  check('attaque R4 : efficacité -33,3 %', r4.attack.efficiency === -33.3);
  check('fautes individuelles ventilées', r4.faults.attack === 1 && r4.faults.total === 3);
  check('deux fautes diverses comptées pour le R4', r4.faults.other === 2);
  check('faute de service comptée', players.find((player) => player.number === 9).faults.serve === 1);

  const groups = model.groupPlayersByPosition(players);
  check('onglet R4 alimenté par deux joueurs', groups.find((group) => group.key === 'outside').players.length === 2);
  check('titulaire classé avant remplaçant', groups.find((group) => group.key === 'outside').players[0].number === 4);

  const alerts = model.buildTacticalAlerts({ statsState });
  check('attaque adverse détectée', alerts.some((alert) => alert.badge === 'ATTAQUE ADVERSE' && alert.metric === '100%'));
  check('réception adverse détectée', alerts.some((alert) => alert.badge === 'RÉCEPTION ADVERSE'));
  check('attaque ASUL en difficulté détectée', alerts.some((alert) => alert.badge === 'ATTAQUE ÉQUIPE'));
  check(
    'alerte fautes joueur avec détail des fautes diverses',
    alerts.some(
      (alert) =>
        alert.badge === 'FAUTES ÉQUIPE' &&
        alert.metric === '3' &&
        alert.metricLabel.includes('2 diverses')
    )
  );
  check('aucune recommandation ou interprétation dans les alertes', alerts.every((alert) => !alert.recommendation));
  check('alertes triées par priorité', alerts[0]?.severity === 'critical');

  const possessions = bridge.fastDirectRowsToPossessions(rows);
  check('3 lignes de distribution converties', possessions.length === 3);
  check('phase transition identifiée sur le service C', possessions[2].serviceType === 'C');
  check('résultat Err converti en faute', possessions[1].attackResult === '=');

  const engine = await vite.ssrLoadModule('/src/utils/excelDistributionEngine.js');
  const report = engine.computeExcelDistributionReport(possessions, { setterFilter: 'ALL', phaseFilter: 'ALL' });
  check('rapport vert compte 3 attaques', report.globalCourt.totalActions === 3);
  check('rapport vert répartit P1 et P4', report.byRotation[0].totalActions === 2 && report.byRotation[3].totalActions === 1);
  check(
    'distribution EN 4 remplie',
    report.globalCourt.boxes['EN 4'].q === 1,
    JSON.stringify(report.globalCourt.boxes)
  );


  const comparisonModule = await vite.ssrLoadModule('/src/features/fast-direct/components/LivePlayerComparison.jsx');
  const comparison = comparisonModule.default;
  const PositionTable = comparisonModule.PositionTable;
  const comparisonHtml = renderToString(React.createElement(comparison, { statsState }));
  check(
    'comparatif rendu avec les cinq postes',
    ['R4', 'Centraux', 'Pointus', 'Passeurs', 'Libéros'].every((label) => comparisonHtml.includes(label))
  );
  check(
    'comparatif affiche les indicateurs demandés',
    comparisonHtml.includes('Réception service') &&
      comparisonHtml.includes('Attaque') &&
      comparisonHtml.includes('Bloc') &&
      comparisonHtml.includes('Défense') &&
      comparisonHtml.includes('Fautes')
  );

  const rolePlayers = model.buildPlayerStats(statsState, 'home', 1);
  for (const roleKey of ['middle', 'opposite', 'setter']) {
    const html = renderToString(
      React.createElement(PositionTable, { players: rolePlayers, roleKey })
    );
    check(
      `${roleKey} masque réception et fautes de réception`,
      !html.includes('Réception service') &&
        !html.includes('Réc.') &&
        html.includes('Attaque') &&
        html.includes('Bloc') &&
        html.includes('Défense')
    );
  }
  const liberoHtml = renderToString(
    React.createElement(PositionTable, { players: rolePlayers, roleKey: 'libero' })
  );
  check(
    'libéro masque service, attaque et bloc',
    liberoHtml.includes('Réception service') &&
      liberoHtml.includes('Défense') &&
      !liberoHtml.includes('Attaque') &&
      !liberoHtml.includes('Bloc') &&
      !liberoHtml.includes('Serv.')
  );
  const outsideHtml = renderToString(
    React.createElement(PositionTable, { players: rolePlayers, roleKey: 'outside' })
  );
  check(
    'R4 conserve toutes les statistiques',
    outsideHtml.includes('Réception service') &&
      outsideHtml.includes('Attaque') &&
      outsideHtml.includes('Bloc') &&
      outsideHtml.includes('Défense') &&
      outsideHtml.includes('Serv.') &&
      outsideHtml.includes('Réc.') &&
      outsideHtml.includes('Div.')
  );

  const squareCss = fs.readFileSync(
    path.join(CLIENT_DIR, 'src', 'features', 'fast-direct', 'fast-direct.css'),
    'utf8'
  );
  check(
    'tous les éléments du Direct utilisent des coins carrés',
    squareCss.includes('border-radius: 0 !important') &&
      inputHtml.includes('body.direct-square *{border-radius:0!important}')
  );

  const bench = (await vite.ssrLoadModule('/src/features/fast-direct/components/LiveBenchView.jsx')).default;
  const benchHtml = renderToString(React.createElement(bench, { statsState }));
  check(
    'banc affiche les alertes et chiffres majeurs',
    benchHtml.includes('ATTAQUE ADVERSE') &&
      benchHtml.includes('100%') &&
      benchHtml.includes('RÉCEPTION ADVERSE')
  );
  check(
    'banc sans texte de recommandation',
    !benchHtml.includes('Adapter les couloirs') &&
      !benchHtml.includes('Priorité au contre') &&
      !benchHtml.includes('Cibler ce joueur')
  );
  const benchWithDistributionHtml = renderToString(
    React.createElement(bench, { statsState, distributionRows: rows })
  ).replace(/<!-- -->/g, '');
  check(
    'banc affiche le document vert de la position actuelle',
    benchWithDistributionHtml.includes('Distribution · document vert') &&
      benchWithDistributionHtml.includes('position actuelle P4') &&
      benchWithDistributionHtml.includes('P1') &&
      benchWithDistributionHtml.includes('P6') &&
      benchWithDistributionHtml.includes('Distribution · P4') &&
      benchWithDistributionHtml.includes('Organisation offensive · P4')
  );
  check('banc sans caméra ni messagerie', !benchHtml.includes('Caméra') && !benchHtml.includes('Messages équipe'));

  const distribution = (await vite.ssrLoadModule('/src/features/fast-direct/components/LiveDistributionReport.jsx')).default;
  const distributionHtml = renderToString(React.createElement(distribution, { rows, teamName: 'ASUL' }));
  check(
    'document vert rendu avec P1..P6',
    distributionHtml.includes('document vert') &&
      distributionHtml.includes('P1') &&
      distributionHtml.includes('P6')
  );

  const tables = (await vite.ssrLoadModule('/src/features/fast-direct/components/LiveAdvancedTables.jsx')).default;
  const tablesHtml = renderToString(React.createElement(tables, { statsState }));
  check(
    'tableaux avancés alimentés',
    tablesHtml.includes('Tableaux du Direct avancé') &&
      tablesHtml.includes('Synthèse') &&
      tablesHtml.includes('Attaque')
  );
} catch (error) {
  failures += 1;
  console.error(error);
} finally {
  await vite.close();
}

console.log(`\n${failures === 0 ? 'Direct unifié validé.' : `${failures} test(s) en échec.`}`);
if (failures > 0) process.exit(1);

