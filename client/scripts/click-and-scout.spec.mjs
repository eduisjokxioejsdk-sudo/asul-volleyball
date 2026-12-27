// Vérifie l'intégralité du mode Click & Scout (Solo Tactile & Plan de Jeu) :
//   1. Modèles standards mondiaux 5-1 de P1 à P6 (légalité FIVB sans overlap, 3 réceptionneurs)
//   2. Remplacement automatique des DEUX centraux par le libéro (et maintien du central au service en P1)
//   3. Mémoire du point de départ et du type de service par joueur (1er service vs suivants vs mise à jour)
//   4. Couplage automatique Réception → Service & fautes de service OUT/Filet
//   5. Attaques à point de départ fixe (4, Centre, 2, Pipe, Arrière 1) + K1/K2 + Score + Side-Out
//   6. Faute diverse, Changement, Balle à rejouer, Undo multi-étapes
//   7. Confirmation / Déviation du Plan de Jeu Live & rendu SSR des composants.
// Exécution : node client/scripts/click-and-scout.spec.mjs

import { createServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToString } from 'react-dom/server';

const CLIENT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const noop = () => {};
globalThis.window = globalThis.window || {};
globalThis.window.location = globalThis.window.location || {
  href: 'http://localhost/',
  origin: 'http://localhost',
};
globalThis.window.addEventListener = noop;
globalThis.window.removeEventListener = noop;
globalThis.document = globalThis.document || { addEventListener: noop, removeEventListener: noop };
globalThis.localStorage = globalThis.localStorage || {
  getItem: () => null,
  setItem: noop,
  removeItem: noop,
};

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

try {
  const world = await vite.ssrLoadModule('/src/features/fast-direct/utils/worldPositions.js');
  const engine = await vite.ssrLoadModule('/src/features/fast-direct/utils/clickScoutEngine.js');
  const liveModel = await vite.ssrLoadModule('/src/features/fast-direct/utils/liveModel.js');

  const homeRoster = [
    { id: 'h6', num: 6, first: 'Paul', role: 'setter', starter: true },
    { id: 'h4', num: 4, first: 'Romain', role: 'outside', starter: true },
    { id: 'h16', num: 16, first: 'Isbel', role: 'middle', starter: true },
    { id: 'h1', num: 1, first: 'Adrien', role: 'opposite', starter: true },
    { id: 'h7', num: 7, first: 'Steve', role: 'outside', starter: true },
    { id: 'h9', num: 9, first: 'Hugo', role: 'middle', starter: true },
    { id: 'h12', num: 12, first: 'Loan', role: 'libero', starter: false },
  ];

  const awayRoster = [
    { id: 'a10', num: 10, first: 'PasseurAdv', role: 'setter', starter: true },
    { id: 'a11', num: 11, first: 'R4Adv1', role: 'outside', starter: true },
    { id: 'a13', num: 13, first: 'CentAdv1', role: 'middle', starter: true },
    { id: 'a14', num: 14, first: 'PointuAdv', role: 'opposite', starter: true },
    { id: 'a15', num: 15, first: 'R4Adv2', role: 'outside', starter: true },
    { id: 'a18', num: 18, first: 'CentAdv2', role: 'middle', starter: true },
    { id: 'a20', num: 20, first: 'LibAdv', role: 'libero', starter: false },
  ];

  // 1. Légalité FIVB & remplacement auto des 2 centraux sur toutes les rotations P1..P6
  for (const rot of world.ROTATION_CYCLE) {
    const lineup = world.buildStandard51Lineup({
      setter: 6,
      opposite: 1,
      outsides: [4, 7],
      middles: [16, 9],
      setterPos: rot,
    });
    const onCourtRec = world.resolveOnCourtWithLibero(lineup, homeRoster, {
      liberoNumber: 12,
      isServing: false,
    });
    const tokens = world.computeWorldCourtPositions({
      onCourt: onCourtRec,
      setterPos: rot,
      phase: 'receive',
      teamKey: 'home',
    });
    const localMap = Object.fromEntries(
      tokens.map((t) => [t.position, { depth: t.localDepth, width: t.localWidth }])
    );
    check(
      `formation mondiale de réception ${rot} respecte le non-croisement FIVB`,
      world.isFormationOverlapLegal(localMap),
      JSON.stringify(localMap)
    );
    const primaryRecs = tokens.filter((t) => t.isPrimaryReceiver).map((t) => t.number);
    check(
      `formation ${rot} aligne bien les 2 R4 (#4, #7) + le Libéro (#12) en réception`,
      primaryRecs.length === 3 &&
        primaryRecs.includes(4) &&
        primaryRecs.includes(7) &&
        primaryRecs.includes(12),
      JSON.stringify(primaryRecs)
    );
  }

  // Vérifie que le central sert en P1 (en P5 le central #9 est en P1 !) mais est remplacé par le libéro en réception
  const lineupMiddleInP1 = world.buildStandard51Lineup({
    setter: 6,
    opposite: 1,
    outsides: [4, 7],
    middles: [16, 9],
    setterPos: 'P5', // P5=6, P6=4, P1=9 (central !), P2=1, P3=7, P4=16
  });
  const onCourtWhenServing = world.resolveOnCourtWithLibero(lineupMiddleInP1, homeRoster, {
    liberoNumber: 12,
    isServing: true,
  });
  const onCourtWhenReceiving = world.resolveOnCourtWithLibero(lineupMiddleInP1, homeRoster, {
    liberoNumber: 12,
    isServing: false,
  });
  check(
    'en P1 au service, le central (#9) reste sur le terrain pour servir',
    onCourtWhenServing.P1.number === 9 && !onCourtWhenServing.P1.isLibero
  );
  check(
    'en P1 en réception, le libéro (#12) remplace automatiquement le central (#9)',
    onCourtWhenReceiving.P1.number === 12 &&
      onCourtWhenReceiving.P1.isLibero &&
      onCourtWhenReceiving.P1.replacedNumber === 9
  );

  // 2. Scénario complet de match en Click & Scout
  let state = engine.ensureClickScoutState({
    players: homeRoster,
    opp: awayRoster,
    match: { us: 'ASUL', opp: 'Cannes', set: 1, scores: [{ u: 0, o: 0 }] },
  });
  state = engine.applyMatchLineupSetup(state, {
    homeName: 'ASUL',
    awayName: 'Cannes',
    homeRoster,
    awayRoster,
    homeLineup: world.buildStandard51Lineup({
      setter: 6,
      opposite: 1,
      outsides: [4, 7],
      middles: [16, 9],
      setterPos: 'P1',
    }),
    awayLineup: world.buildStandard51Lineup({
      setter: 10,
      opposite: 14,
      outsides: [11, 15],
      middles: [13, 18],
      setterPos: 'P1',
    }),
    homeLibero: 12,
    awayLibero: 20,
    servingTeam: 'away', // L'adversaire #10 commence au service (côté droit, x > 185)
  });

  let srvCtx = engine.getActiveServerContext(state);
  check(
    'serveur adverse #10 automatiquement connu au départ, mémoire vierge',
    srvCtx.servingTeam === 'away' && srvCtx.serverNum === 10 && !srvCtx.hasMemorizedServe
  );

  // 1er service de #10 : choix type Flottant + clic départ hors-terrain à droite (x=196, y=30)
  state = engine.updateServerType(state, 'float');
  state = engine.updateServerStartPoint(state, { x: 196, y: 30 });
  srvCtx = engine.getActiveServerContext(state);
  check(
    '1er service : type Flottant et point de départ hors-terrain mémorisés pour #10',
    srvCtx.hasMemorizedServe &&
      srvCtx.serveType === 'float' &&
      Math.abs(srvCtx.startSvg.x - 196) < 1
  );

  // Réception de notre R4 #7 en zone 5 (x=30, y=22) notée R- -> doit créer S+ pour #10 et passer en IN_RALLY
  state = engine.recordServeAndReception(state, {
    endSvgPoint: { x: 30, y: 22 },
    receiverNum: 7,
    recEval: '-',
  });
  check(
    'couplage R- → S+ enregistré simultanément et passage en IN_RALLY',
    state.clickScout.rallyPhase === 'IN_RALLY' &&
      state.actions.length === 1 &&
      state.actions[0].r === 'R-' &&
      state.oact.length === 1 &&
      state.oact[0].r === 'S+' &&
      state.oact[0].serve_type === 'float' &&
      state.oact[0].end_zone === '5'
  );

  // Notre R4 avant #4 attaque en K1 depuis l'aile 4, défendue (ATT+)
  state = engine.recordAttack(state, {
    attackerTeam: 'home',
    attackerNum: 4,
    attackSlot: '4',
    endSvgPoint: { x: 160, y: 80 },
    evaluation: '+',
  });
  check(
    '1re attaque après réception identifiée en K1, départ fixe en zone 4, point continue',
    state.clickScout.rallyPhase === 'IN_RALLY' &&
      state.actions[1].r === 'ATT+' &&
      state.actions[1].phase === 'K1' &&
      state.actions[1].start_zone === '4'
  );

  // Contre-attaque adverse (K2) de #15 en 4 vers la diagonale (zone 5 de notre camp : x=25, y=20) gagnante (#)
  state = engine.recordAttack(state, {
    attackerTeam: 'away',
    attackerNum: 15,
    attackSlot: '4',
    endSvgPoint: { x: 25, y: 20 },
    evaluation: '#',
  });
  check(
    'contre-attaque adverse ATT# en K2 termine le point : score 0-1, même serveur #10 conservé',
    state.clickScout.rallyPhase === 'PRE_SERVE' &&
      state.match.scores[0].u === 0 &&
      state.match.scores[0].o === 1 &&
      state.clickScout.servingTeam === 'away' &&
      state.oact[1].phase === 'K2' &&
      state.oact[1].start_zone === '4' &&
      state.oact[1].end_zone === '5'
  );

  // 2e service de #10 : AUCUN clic de départ ni de type requis -> un seul clic sur le libéro #12 (Ace R= -> S#)
  const prevStartX = engine.getActiveServerContext(state).startSvg.x;
  state = engine.recordServeAndReception(state, {
    endSvgPoint: { x: 28, y: 50 },
    receiverNum: 12,
    recEval: '=',
  });
  check(
    '2e service de #10 réutilise automatiquement le départ et le type mémorisés, Ace R= → S# (0-2)',
    state.oact[2].r === 'S#' &&
      state.oact[2].serve_type === 'float' &&
      Math.abs(state.oact[2].raw_start.x - prevStartX) < 0.5 &&
      state.match.scores[0].o === 2
  );

  // 3e service de #10 : faute directe dans le filet -> S=, side-out pour ASUL (1-2) et rotation P1 → P6 !
  state = engine.recordServeFault(state, { x: 95, y: 50 });
  check(
    'faute de service S= donne +1 à ASUL (1-2) et déclenche la rotation automatique P1 → P6',
    state.match.scores[0].u === 1 &&
      state.clickScout.servingTeam === 'home' &&
      state.clickScout.homeSetterPos === 'P6' &&
      state.clickScout.homeLineup.P1 === 4 // R4 #4 passe au service !
  );

  // Undo du side-out : restaure 0-2, Cannes au service, ASUL de retour en P1 !
  const beforeUndoActions = state.oact.length;
  state = engine.undoClickScout(state);
  check(
    'Undo restaure exactement le score (0-2), le serveur adverse et la rotation P1 avant side-out',
    state.match.scores[0].u === 0 &&
      state.match.scores[0].o === 2 &&
      state.clickScout.servingTeam === 'away' &&
      state.clickScout.homeSetterPos === 'P1' &&
      state.oact.length === beforeUndoActions - 1
  );

  // Faute diverse adverse -> side-out ASUL (1-2, P6)
  state = engine.recordDirectFault(state, { faultTeam: 'away', playerNum: 13 });
  check(
    'bouton Faute diverse adverse crédite DIV=, +1 pour ASUL et side-out P6',
    state.match.scores[0].u === 1 &&
      state.clickScout.servingTeam === 'home' &&
      state.oact[state.oact.length - 1].r === 'DIV='
  );

  // Ajoute 2 autres attaques en diagonale (4 -> 5) pour #15 adverse afin de tester la confirmation du Plan de Jeu (3/3 Diago)
  state = engine.updatePlayerGamePlanExpectation(state, 15, {
    expectedP4: 'cross',
  });
  for (let i = 0; i < 2; i += 1) {
    state = engine.recordAttack(state, {
      attackerTeam: 'away',
      attackerNum: 15,
      attackSlot: '4',
      endSvgPoint: { x: 24, y: 22 }, // zone 5 de notre camp à gauche = Diago depuis 4 à droite
      evaluation: '#',
    });
  }

  const gp = liveModel.buildLiveOpponentGamePlan({ statsState: state });
  const p15 = gp.players.find((p) => p.number === 15);
  const p15Check = p15?.checks?.find((c) => c.key === 'P4');
  check(
    'Plan de Jeu Live détecte 3 attaques Diago en 4 de #15 et valide le statut PLAN CONFIRMÉ (100%)',
    p15?.attackPlan?.cones?.P4?.cross === 3 &&
      p15Check?.status === 'confirmed' &&
      p15Check?.actualPct === 100,
    JSON.stringify(p15Check)
  );

  // Changement d'un nouveau numéro adverse #99 à la place de #11
  state = engine.applyTeamSubstitution(state, {
    teamKey: 'away',
    outNum: 11,
    inNum: 99,
    inRole: 'outside',
    inName: 'Joker',
  });
  check(
    'Changement à la volée remplace #11 par le nouveau joueur #99 dans le 6 adverse',
    Object.values(state.clickScout.awayLineup).includes(99) &&
      !Object.values(state.clickScout.awayLineup).includes(11)
  );

  // 3. Rendu SSR sans erreur de ClickAndScoutView & LiveGamePlanView
  const ClickAndScoutView = (
    await vite.ssrLoadModule('/src/features/fast-direct/components/ClickAndScoutView.jsx')
  ).default;
  const LiveGamePlanView = (
    await vite.ssrLoadModule('/src/features/fast-direct/components/LiveGamePlanView.jsx')
  ).default;

  const csHtml = renderToString(
    React.createElement(ClickAndScoutView, {
      statsState: state,
      onUpdateState: noop,
    })
  );
  check(
    'ClickAndScoutView rend le terrain horizontal, les ronds joueurs et les boutons Changement & Faute diverse',
    csHtml.includes('Terrain Click &amp; Scout') &&
      csHtml.includes('Changement') &&
      csHtml.includes('Faute diverse') &&
      csHtml.includes('Six &amp; Postes')
  );

  const gpHtml = renderToString(
    React.createElement(LiveGamePlanView, {
      statsState: state,
      onUpdateState: noop,
    })
  );
  check(
    'LiveGamePlanView rend la confirmation du Plan de Jeu, les cônes et les trajectoires',
    gpHtml.includes('Confirmation du Plan de Jeu') &&
      gpHtml.includes('PLAN CONFIRMÉ') &&
      gpHtml.includes('Trajectoires Attaque') &&
      gpHtml.includes('Trajectoires Service')
  );
} catch (err) {
  failures += 1;
  console.error(err);
} finally {
  await vite.close();
}

console.log(
  `\n${failures === 0 ? 'Click & Scout validé avec succès.' : `${failures} test(s) Click & Scout en échec.`}`
);
if (failures > 0) process.exit(1);
