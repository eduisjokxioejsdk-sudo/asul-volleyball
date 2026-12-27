// ============================================================================
// AUTOMATE D'ÉTAT CLICK & SCOUT — MODE DIRECT SOLO TACTILE
//
// Gère de manière immuable l'intégralité d'un match en prise directe solo :
//   - Mémoire du point de départ et du type de service par joueur (1re saisie
//     puis réutilisation automatique en 1 clic, mise à jour optionnelle hors-terrain)
//   - Couplage automatique Réception → Service (1 note évalue les deux joueurs)
//   - Enchaînement des attaques en cours d'échange (départ fixe selon 4 / 3 / 2 / Pipe / Arrière 1)
//   - Calcul automatique K1 (Side-Out) vs K2 (Transition), Score, Side-Out & Rotation P1..P6
//   - Changement joueur, Faute diverse par équipe, Balle à rejouer, Undo multi-niveaux.
// ============================================================================

import {
  COURT_POSITIONS,
  normalizeLineup,
  rotateLineup,
  rotateSetterPos,
  substitute,
} from '../../../utils/rotation.js';
import { normalizeServeType } from '../../../utils/trajectory.js';
import { normalizePlayerRole } from './liveModel.js';
import {
  DEFAULT_SERVE_START_LOCAL,
  FIXED_ATTACK_ORIGINS_LOCAL,
  buildTrajectoryPayload,
  courtSideForTeam,
  detectSetterRotation,
  inferStandard51FromRoster,
  localToSvg,
  normalizeRotationCode,
  resolveOnCourtWithLibero,
  svgToLocal,
} from './worldPositions.js';

/** Table de correspondance automatique : Note de Réception → Note du Service adverse/nôtre. */
export const PAIRING_REC_TO_SERVE = {
  '#': '-', // Réception parfaite  -> Service négatif (facile)
  '+': '0', // Réception positive  -> Service neutre
  '!': '!', // Réception 3 mètres  -> Service médian (!)
  '0': '0', // Réception neutre    -> Service neutre
  '-': '+', // Réception négative  -> Service positif (met en difficulté)
  '/': '+', // Overpass direct     -> Service positif (balle qui repasse)
  '=': '#', // Ace / faute récep   -> Service gagnant (Ace #)
};

const MAX_UNDO_HISTORY = 30;

function makeId(prefix = 'cs') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function playerNum(player) {
  return Number(player?.num ?? player?.number ?? player?.player_number ?? 0) || 0;
}

function defaultHomeRoster() {
  return [
    { id: 'us_1', num: 6, first: 'Passeur', name: '', role: 'setter', starter: true },
    { id: 'us_2', num: 4, first: 'R4', name: '1', role: 'outside', starter: true },
    { id: 'us_3', num: 16, first: 'Central', name: '1', role: 'middle', starter: true },
    { id: 'us_4', num: 1, first: 'Pointu', name: '', role: 'opposite', starter: true },
    { id: 'us_5', num: 7, first: 'R4', name: '2', role: 'outside', starter: true },
    { id: 'us_6', num: 9, first: 'Central', name: '2', role: 'middle', starter: true },
    { id: 'us_7', num: 12, first: 'Libéro', name: '', role: 'libero', starter: false },
  ];
}

function defaultAwayRoster() {
  return [
    { id: 'opp_1', num: 1, first: 'Adv', name: '', role: 'setter', starter: true },
    { id: 'opp_2', num: 2, first: 'Adv', name: '', role: 'outside', starter: true },
    { id: 'opp_3', num: 3, first: 'Adv', name: '', role: 'middle', starter: true },
    { id: 'opp_4', num: 4, first: 'Adv', name: '', role: 'opposite', starter: true },
    { id: 'opp_5', num: 5, first: 'Adv', name: '', role: 'outside', starter: true },
    { id: 'opp_6', num: 6, first: 'Adv', name: '', role: 'middle', starter: true },
    { id: 'opp_7', num: 7, first: 'Adv', name: '', role: 'libero', starter: false },
    ...Array.from({ length: 7 }, (_, i) => ({
      id: `opp_${i + 8}`,
      num: i + 8,
      first: 'Adv',
      name: '',
      role: 'universal',
      starter: false,
    })),
  ];
}

function mapTeamRosterFromEntity(team, prefix = 'us') {
  const list = Array.isArray(team?.players) ? team.players : [];
  if (!list.length) return null;
  return list.map((p, idx) => {
    const rawName = String(p?.name || '').trim();
    const parts = rawName ? rawName.split(/\s+/) : [];
    const first = parts[0] || (prefix === 'opp' ? 'Adv' : 'Joueur');
    const name = parts.slice(1).join(' ');
    const num = Number(p?.number ?? p?.num ?? idx + 1) || idx + 1;
    return {
      id: `${prefix}_${p?.id ?? num}_${idx}`,
      num,
      first,
      name,
      role: normalizePlayerRole(p?.role),
      starter: idx < 6,
    };
  });
}

function legacyLineupFromP(lineupP) {
  const norm = normalizeLineup(lineupP);
  return {
    1: norm.P1 ? String(norm.P1) : '',
    2: norm.P2 ? String(norm.P2) : '',
    3: norm.P3 ? String(norm.P3) : '',
    4: norm.P4 ? String(norm.P4) : '',
    5: norm.P5 ? String(norm.P5) : '',
    6: norm.P6 ? String(norm.P6) : '',
  };
}

function pLineupFromLegacy(legacy, roster = []) {
  if (legacy && typeof legacy === 'object') {
    const hasP = COURT_POSITIONS.some((pos) => Number(legacy[pos]) > 0);
    if (hasP) return normalizeLineup(legacy);
    const converted = {
      P1: Number(legacy[1]) || null,
      P2: Number(legacy[2]) || null,
      P3: Number(legacy[3]) || null,
      P4: Number(legacy[4]) || null,
      P5: Number(legacy[5]) || null,
      P6: Number(legacy[6]) || null,
    };
    if (COURT_POSITIONS.some((pos) => Number(converted[pos]) > 0)) {
      return converted;
    }
  }
  return inferStandard51FromRoster(roster, 'P1');
}

function syncStartersOnRoster(roster = [], lineupP = {}) {
  const onCourtNums = new Set(
    COURT_POSITIONS.map((pos) => Number(lineupP?.[pos])).filter((n) => n > 0)
  );
  return (Array.isArray(roster) ? roster : []).map((p) => ({
    ...p,
    num: playerNum(p) || p.num,
    role: normalizePlayerRole(p?.role),
    starter: onCourtNums.has(playerNum(p)),
  }));
}

function detectLiberoNumber(roster = [], explicit = null) {
  if (Number(explicit) > 0) return Number(explicit);
  const found = (Array.isArray(roster) ? roster : []).find(
    (p) => normalizePlayerRole(p?.role) === 'libero'
  );
  return found ? playerNum(found) : null;
}

/**
 * Garantit qu'un état `statsState` possède une structure `clickScout` complète et cohérente.
 */
export function ensureClickScoutState(
  rawState = {},
  { homeTeam = null, awayTeam = null, session = null } = {}
) {
  const base = rawState && typeof rawState === 'object' ? rawState : {};

  const rawPlayers =
    Array.isArray(base.players) && base.players.length
      ? base.players
      : mapTeamRosterFromEntity(homeTeam, 'us') || defaultHomeRoster();

  const rawOpp =
    Array.isArray(base.opp) && base.opp.length
      ? base.opp
      : mapTeamRosterFromEntity(awayTeam, 'opp') || defaultAwayRoster();

  // Si les fiches équipes fournissent des rôles absents de l'état, on les enrichit sans écraser
  const enrichWithTeamEntity = (list, teamEntity) => {
    const entityPlayers = Array.isArray(teamEntity?.players) ? teamEntity.players : [];
    if (!entityPlayers.length) return list;
    const byNum = new Map(
      entityPlayers.map((p) => [Number(p.number), normalizePlayerRole(p.role)])
    );
    return list.map((p) => {
      const curRole = normalizePlayerRole(p?.role);
      const entityRole = byNum.get(playerNum(p));
      return {
        ...p,
        role: curRole !== 'universal' ? curRole : entityRole || 'universal',
      };
    });
  };

  const enrichedHome = enrichWithTeamEntity(rawPlayers, homeTeam);
  const enrichedAway = enrichWithTeamEntity(rawOpp, awayTeam);

  const existingCs = base.clickScout && typeof base.clickScout === 'object' ? base.clickScout : {};
  const homeLineup = existingCs.homeLineup
    ? normalizeLineup(existingCs.homeLineup)
    : pLineupFromLegacy(base.lineup, enrichedHome);
  const awayLineup = existingCs.awayLineup
    ? normalizeLineup(existingCs.awayLineup)
    : pLineupFromLegacy(base.oppLineup, enrichedAway);

  const players = syncStartersOnRoster(enrichedHome, homeLineup);
  const opp = syncStartersOnRoster(enrichedAway, awayLineup);

  const homeLibero = detectLiberoNumber(
    players,
    existingCs.homeLibero ?? homeTeam?.libero ?? homeTeam?.libero_number
  );
  const awayLibero = detectLiberoNumber(
    opp,
    existingCs.awayLibero ?? awayTeam?.libero ?? awayTeam?.libero_number
  );

  const homeSetterPos = detectSetterRotation(
    homeLineup,
    players,
    existingCs.homeSetterPos || 'P1'
  );
  const awaySetterPos = detectSetterRotation(
    awayLineup,
    opp,
    existingCs.awaySetterPos || 'P1'
  );

  const scores =
    Array.isArray(base.match?.scores) && base.match.scores.length
      ? base.match.scores.map((s) => ({
          ...s,
          u: Math.max(0, Number(s?.u) || 0),
          o: Math.max(0, Number(s?.o) || 0),
        }))
      : [{ u: 0, o: 0 }];
  const setNum = Math.max(1, Math.min(Number(base.match?.set) || 1, scores.length));

  const servingTeam = existingCs.servingTeam === 'away' ? 'away' : 'home';
  const rallyPhase = existingCs.rallyPhase === 'IN_RALLY' ? 'IN_RALLY' : 'PRE_SERVE';

  const clickScout = {
    initialized: true,
    firstServerSet1: existingCs.firstServerSet1 === 'away' ? 'away' : 'home',
    servingTeam,
    rallyPhase,
    rallyServingTeam:
      existingCs.rallyServingTeam === 'away' || existingCs.rallyServingTeam === 'home'
        ? existingCs.rallyServingTeam
        : servingTeam,
    rallyId: existingCs.rallyId || makeId('rally'),
    rallyAttackCount: Number(existingCs.rallyAttackCount) || 0,
    receptionDoneForTeam: existingCs.receptionDoneForTeam || null,
    homeLineup,
    awayLineup,
    homeSetterPos,
    awaySetterPos,
    homeLibero,
    awayLibero,
    liberoAuto: {
      home: existingCs.liberoAuto?.home !== false,
      away: existingCs.liberoAuto?.away !== false,
    },
    courtFlipped: Boolean(existingCs.courtFlipped),
    serveMemory:
      existingCs.serveMemory && typeof existingCs.serveMemory === 'object'
        ? existingCs.serveMemory
        : {},
    setStartConfigs:
      existingCs.setStartConfigs && typeof existingCs.setStartConfigs === 'object'
        ? existingCs.setStartConfigs
        : {},
    trajectoryMatchId: existingCs.trajectoryMatchId || null,
    history: Array.isArray(existingCs.history) ? existingCs.history : [],
  };

  return {
    v: Number(base.v) || 2,
    ...base,
    players,
    opp,
    match: {
      id: base.match?.id || makeId('match'),
      us:
        String(base.match?.us || session?.team1_name || homeTeam?.name || 'Notre équipe').trim() ||
        'Notre équipe',
      opp:
        String(base.match?.opp || session?.team2_name || awayTeam?.name || 'Adversaire').trim() ||
        'Adversaire',
      date: base.match?.date || new Date().toISOString().slice(0, 10),
      place: base.match?.place || '',
      set: setNum,
      scores,
      adv: base.match?.adv || { s: 0, a: 0, d: 0 },
      done: Boolean(base.match?.done),
    },
    actions: Array.isArray(base.actions) ? base.actions : [],
    oact: Array.isArray(base.oact) ? base.oact : [],
    archive: Array.isArray(base.archive) ? base.archive : [],
    lineup: legacyLineupFromP(homeLineup),
    oppLineup: legacyLineupFromP(awayLineup),
    clickScout,
    gamePlan: base.gamePlan && typeof base.gamePlan === 'object' ? base.gamePlan : {},
  };
}

function pushUndoSnapshot(state, label = '', addedHomeIds = [], addedAwayIds = []) {
  const { history = [], ...csWithoutHistory } = state.clickScout || {};
  const snap = {
    ts: new Date().toISOString(),
    label,
    match: JSON.parse(JSON.stringify(state.match)),
    players: JSON.parse(JSON.stringify(state.players)),
    opp: JSON.parse(JSON.stringify(state.opp)),
    clickScout: JSON.parse(JSON.stringify(csWithoutHistory)),
    addedHomeIds,
    addedAwayIds,
  };
  return [...history.slice(-(MAX_UNDO_HISTORY - 1)), snap];
}

function findOrMakeRosterPlayer(roster, num, teamKey) {
  const n = Number(num) || 0;
  const found = (Array.isArray(roster) ? roster : []).find((p) => playerNum(p) === n);
  if (found) return { player: found, roster };
  const created = {
    id: `${teamKey === 'away' ? 'opp' : 'us'}_auto_${n}`,
    num: n,
    first: teamKey === 'away' ? 'Adv' : 'Joueur',
    name: '',
    role: 'universal',
    starter: false,
  };
  return { player: created, roster: [...(roster || []), created] };
}

/** Retourne les informations complètes sur le serveur actif et sa mémoire de service. */
export function getActiveServerContext(state) {
  const cs = state?.clickScout || {};
  const servingTeam = cs.servingTeam === 'away' ? 'away' : 'home';
  const receivingTeam = servingTeam === 'away' ? 'home' : 'away';
  const lineup = servingTeam === 'away' ? cs.awayLineup : cs.homeLineup;
  const roster = servingTeam === 'away' ? state?.opp : state?.players;
  const serverNum = Number(lineup?.P1) || playerNum(roster?.[0]) || 1;
  const serverPlayer = (roster || []).find((p) => playerNum(p) === serverNum) || {
    num: serverNum,
    first: '',
    name: '',
  };
  const memKey = `${servingTeam}:${serverNum}`;
  const mem = cs.serveMemory?.[memKey] || null;
  const serveCourtSide = courtSideForTeam(servingTeam, cs.courtFlipped);
  const receiveCourtSide = courtSideForTeam(receivingTeam, cs.courtFlipped);
  const startLocal = mem?.startLocal || DEFAULT_SERVE_START_LOCAL;
  const startSvg = localToSvg(startLocal, serveCourtSide);

  return {
    servingTeam,
    receivingTeam,
    serverNum,
    serverPlayer,
    memKey,
    hasMemorizedServe: Boolean(mem?.initialized),
    serveType: normalizeServeType(mem?.serveType),
    startLocal,
    startSvg,
    serveCourtSide,
    receiveCourtSide,
  };
}

/**
 * Résout l'état visuel complet des 12 joueurs sur le terrain horizontal
 * pour la phase actuelle (`PRE_SERVE` ou `IN_RALLY`).
 */
export function computeCourtViewModel(state) {
  const cs = state?.clickScout || {};
  const isPreServe = cs.rallyPhase !== 'IN_RALLY';
  const serverCtx = getActiveServerContext(state);

  // Pendant un échange en cours, le central qui vient de servir en P1 reste sur le terrain
  const homeServingForLibero = isPreServe
    ? cs.servingTeam === 'home'
    : cs.rallyServingTeam === 'home';
  const awayServingForLibero = isPreServe
    ? cs.servingTeam === 'away'
    : cs.rallyServingTeam === 'away';

  const homeOnCourt = resolveOnCourtWithLibero(cs.homeLineup, state?.players, {
    liberoNumber: cs.homeLibero,
    isServing: homeServingForLibero,
    liberoEnabled: cs.liberoAuto?.home !== false,
  });

  const awayOnCourt = resolveOnCourtWithLibero(cs.awayLineup, state?.opp, {
    liberoNumber: cs.awayLibero,
    isServing: awayServingForLibero,
    liberoEnabled: cs.liberoAuto?.away !== false,
  });

  const homePhase = isPreServe
    ? cs.servingTeam === 'home'
      ? 'serve'
      : 'receive'
    : 'base';
  const awayPhase = isPreServe
    ? cs.servingTeam === 'away'
      ? 'serve'
      : 'receive'
    : 'base';

  const homeTokens = computeTeamTokens({
    onCourt: homeOnCourt,
    setterPos: cs.homeSetterPos,
    phase: homePhase,
    teamKey: 'home',
    courtFlipped: cs.courtFlipped,
    serveStartLocal: cs.servingTeam === 'home' ? serverCtx.startLocal : null,
  });

  const awayTokens = computeTeamTokens({
    onCourt: awayOnCourt,
    setterPos: cs.awaySetterPos,
    phase: awayPhase,
    teamKey: 'away',
    courtFlipped: cs.courtFlipped,
    serveStartLocal: cs.servingTeam === 'away' ? serverCtx.startLocal : null,
  });

  return {
    isPreServe,
    serverCtx,
    homeOnCourt,
    awayOnCourt,
    homePhase,
    awayPhase,
    homeTokens,
    awayTokens,
  };
}

function computeTeamTokens(args) {
  return computeWorldCourtPositionsInternal(args);
}

// Import direct évitant tout cycle lors du SSR
import { computeWorldCourtPositions as computeWorldCourtPositionsInternal } from './worldPositions.js';

/** Met à jour le point de départ mémorisé du serveur actif (clic hors-terrain côté serveur). */
export function updateServerStartPoint(state, svgPoint) {
  const ctx = getActiveServerContext(state);
  const local = svgToLocal(svgPoint, ctx.serveCourtSide);
  if (!local) return state;

  const clampedLocal = {
    depth: Math.min(-0.5, Math.max(-2.5, local.depth)),
    width: Math.min(8.8, Math.max(0.2, local.width)),
  };

  const prevMem = state.clickScout.serveMemory?.[ctx.memKey] || {};
  return {
    ...state,
    clickScout: {
      ...state.clickScout,
      serveMemory: {
        ...state.clickScout.serveMemory,
        [ctx.memKey]: {
          ...prevMem,
          startLocal: clampedLocal,
          serveType: normalizeServeType(prevMem.serveType),
          initialized: true,
        },
      },
    },
  };
}

/** Met à jour le type de service mémorisé ('smashed' | 'float') du serveur actif (ou d'un joueur donné). */
export function updateServerType(state, serveType, customTeam = null, customNum = null) {
  const ctx = getActiveServerContext(state);
  const team = customTeam || ctx.servingTeam;
  const num = Number(customNum) || ctx.serverNum;
  const key = `${team}:${num}`;
  const prevMem = state.clickScout.serveMemory?.[key] || {};
  return {
    ...state,
    clickScout: {
      ...state.clickScout,
      serveMemory: {
        ...state.clickScout.serveMemory,
        [key]: {
          startLocal: prevMem.startLocal || DEFAULT_SERVE_START_LOCAL,
          serveType: normalizeServeType(serveType),
          initialized: Boolean(prevMem.initialized),
        },
      },
    },
  };
}

/** Applique la fin d'un point : score +1, side-out + rotation horaire si changement de serveur. */
function finalizePoint(cs, match, winnerTeam) {
  const setIdx = Math.max(0, (Number(match.set) || 1) - 1);
  const scores = match.scores.map((s, idx) => {
    if (idx !== setIdx) return s;
    return {
      ...s,
      u: winnerTeam === 'home' ? (Number(s.u) || 0) + 1 : Number(s.u) || 0,
      o: winnerTeam === 'away' ? (Number(s.o) || 0) + 1 : Number(s.o) || 0,
    };
  });

  const rallyServer = cs.rallyServingTeam || cs.servingTeam;
  const isSideOut = winnerTeam !== rallyServer;

  let nextHomeLineup = cs.homeLineup;
  let nextAwayLineup = cs.awayLineup;
  let nextHomePos = cs.homeSetterPos;
  let nextAwayPos = cs.awaySetterPos;

  if (isSideOut) {
    if (winnerTeam === 'home') {
      nextHomeLineup = rotateLineup(cs.homeLineup);
      nextHomePos = rotateSetterPos(cs.homeSetterPos, 1) || 'P1';
    } else {
      nextAwayLineup = rotateLineup(cs.awayLineup);
      nextAwayPos = rotateSetterPos(cs.awaySetterPos, 1) || 'P1';
    }
  }

  return {
    nextMatch: {
      ...match,
      scores,
    },
    nextCs: {
      ...cs,
      servingTeam: winnerTeam,
      rallyServingTeam: winnerTeam,
      rallyPhase: 'PRE_SERVE',
      rallyId: makeId('rally'),
      rallyAttackCount: 0,
      receptionDoneForTeam: null,
      homeLineup: nextHomeLineup,
      awayLineup: nextAwayLineup,
      homeSetterPos: nextHomePos,
      awaySetterPos: nextAwayPos,
    },
  };
}

/**
 * Enregistre une faute directe au service (`S=`, filet ou hors-limites) :
 * +1 point automatique pour l'équipe en réception + side-out & rotation.
 */
export function recordServeFault(state, endSvgPoint = null, { startSvgOverride = null } = {}) {
  const ctx = getActiveServerContext(state);
  const cs = state.clickScout;
  const startSvg = startSvgOverride || ctx.startSvg;
  const effectiveEnd =
    endSvgPoint ||
    localToSvg({ depth: 9.0, width: 4.5 }, ctx.serveCourtSide);

  const traj = buildTrajectoryPayload(startSvg, effectiveEnd, ctx.servingTeam, cs.courtFlipped);
  const rosterKey = ctx.servingTeam === 'away' ? 'opp' : 'players';
  const { player: srvPlayer, roster: updatedRoster } = findOrMakeRosterPlayer(
    state[rosterKey],
    ctx.serverNum,
    ctx.servingTeam
  );

  const actionId = makeId('act');
  const now = new Date().toISOString();
  const winnerSideCode = ctx.receivingTeam === 'home' ? 'u' : 'o';
  const srvRot = ctx.servingTeam === 'away' ? cs.awaySetterPos : cs.homeSetterPos;
  const recRot = ctx.receivingTeam === 'away' ? cs.awaySetterPos : cs.homeSetterPos;

  const serveAction = {
    id: actionId,
    pid: srvPlayer.id,
    num: ctx.serverNum,
    k: 'S',
    r: 'S=',
    set: state.match.set,
    ts: now,
    sc: winnerSideCode,
    z: traj.start_zone ? `P${traj.start_zone}` : 'P1',
    serve_type: ctx.serveType,
    rot: srvRot,
    opp_rot: recRot,
    phase: 'S',
    rally_id: cs.rallyId,
    ...traj,
  };

  // Mémorise le point de départ et le type pour les services suivants de ce joueur
  const nextStartLocal = startSvgOverride
    ? svgToLocal(startSvgOverride, ctx.serveCourtSide)
    : ctx.startLocal;
  const nextMem = {
    ...cs.serveMemory,
    [ctx.memKey]: {
      startLocal: nextStartLocal || ctx.startLocal,
      serveType: ctx.serveType,
      initialized: true,
    },
  };

  const addedHome = ctx.servingTeam === 'home' ? [actionId] : [];
  const addedAway = ctx.servingTeam === 'away' ? [actionId] : [];
  const history = pushUndoSnapshot(state, `S= #${ctx.serverNum}`, addedHome, addedAway);

  const { nextMatch, nextCs } = finalizePoint(
    { ...cs, serveMemory: nextMem },
    state.match,
    ctx.receivingTeam
  );

  return {
    ...state,
    [rosterKey]: syncStartersOnRoster(
      updatedRoster,
      ctx.servingTeam === 'away' ? nextCs.awayLineup : nextCs.homeLineup
    ),
    players:
      ctx.servingTeam === 'home'
        ? syncStartersOnRoster(updatedRoster, nextCs.homeLineup)
        : syncStartersOnRoster(state.players, nextCs.homeLineup),
    opp:
      ctx.servingTeam === 'away'
        ? syncStartersOnRoster(updatedRoster, nextCs.awayLineup)
        : syncStartersOnRoster(state.opp, nextCs.awayLineup),
    match: nextMatch,
    actions: ctx.servingTeam === 'home' ? [...state.actions, serveAction] : state.actions,
    oact: ctx.servingTeam === 'away' ? [...state.oact, serveAction] : state.oact,
    lineup: legacyLineupFromP(nextCs.homeLineup),
    oppLineup: legacyLineupFromP(nextCs.awayLineup),
    clickScout: {
      ...nextCs,
      history,
    },
  };
}

/**
 * Enregistre de façon couplée le Service ET la Réception à partir d'une seule note de réception :
 * - Crée l'action `S` avec sa trajectoire complète (départ mémorisé -> point d'arrivée) et sa note miroir
 * - Crée l'action `R` sur le réceptionneur touché (avec zone de réception)
 * - Si `recEval === '='` (Ace -> `S#`), clôt le point (+1 pour l'équipe au service)
 * - Sinon, bascule l'échange en `IN_RALLY` (les deux 6 prennent leurs positions de Base).
 */
export function recordServeAndReception(
  state,
  { endSvgPoint, receiverNum, recEval = '+', startSvgOverride = null, serveTypeOverride = null }
) {
  const ctx = getActiveServerContext(state);
  const cs = state.clickScout;
  const cleanRecEval = PAIRING_REC_TO_SERVE[recEval] ? recEval : '+';
  const pairedServeEval = PAIRING_REC_TO_SERVE[cleanRecEval];
  const effectiveServeType = serveTypeOverride
    ? normalizeServeType(serveTypeOverride)
    : ctx.serveType;

  const startSvg = startSvgOverride || ctx.startSvg;
  const effectiveEnd =
    endSvgPoint || localToSvg({ depth: 2.6, width: 4.5 }, ctx.receiveCourtSide);
  const traj = buildTrajectoryPayload(startSvg, effectiveEnd, ctx.servingTeam, cs.courtFlipped);

  const srvRosterKey = ctx.servingTeam === 'away' ? 'opp' : 'players';
  const recRosterKey = ctx.receivingTeam === 'away' ? 'opp' : 'players';

  const { player: srvPlayer, roster: nextSrvRoster } = findOrMakeRosterPlayer(
    state[srvRosterKey],
    ctx.serverNum,
    ctx.servingTeam
  );
  const { player: recPlayer, roster: nextRecRoster } = findOrMakeRosterPlayer(
    state[recRosterKey],
    receiverNum,
    ctx.receivingTeam
  );

  const serveActionId = makeId('srv');
  const recActionId = makeId('rec');
  const now = new Date().toISOString();
  const isAce = cleanRecEval === '=';
  const srvRot = ctx.servingTeam === 'away' ? cs.awaySetterPos : cs.homeSetterPos;
  const recRot = ctx.receivingTeam === 'away' ? cs.awaySetterPos : cs.homeSetterPos;

  const serveAction = {
    id: serveActionId,
    pid: srvPlayer.id,
    num: ctx.serverNum,
    k: 'S',
    r: `S${pairedServeEval}`,
    set: state.match.set,
    ts: now,
    ...(isAce ? { sc: ctx.servingTeam === 'home' ? 'u' : 'o' } : {}),
    z: traj.start_zone ? `P${traj.start_zone}` : 'P1',
    serve_type: effectiveServeType,
    paired_id: recActionId,
    rot: srvRot,
    opp_rot: recRot,
    phase: 'S',
    rally_id: cs.rallyId,
    ...traj,
  };

  const recAction = {
    id: recActionId,
    pid: recPlayer.id,
    num: Number(receiverNum) || recPlayer.num,
    k: 'R',
    r: `R${cleanRecEval}`,
    set: state.match.set,
    ts: now,
    z: traj.end_zone ? `P${traj.end_zone}` : 'P6',
    start_zone: traj.end_zone || null,
    end_zone: traj.end_zone || null,
    end_subzone: traj.end_subzone || null,
    paired_id: serveActionId,
    server_num: ctx.serverNum,
    serve_type: effectiveServeType,
    rot: recRot,
    opp_rot: srvRot,
    phase: 'K1',
    rally_id: cs.rallyId,
  };

  const nextStartLocal = startSvgOverride
    ? svgToLocal(startSvgOverride, ctx.serveCourtSide)
    : ctx.startLocal;
  const nextMem = {
    ...cs.serveMemory,
    [ctx.memKey]: {
      startLocal: nextStartLocal || ctx.startLocal,
      serveType: effectiveServeType,
      initialized: true,
    },
  };

  const addedHome =
    ctx.servingTeam === 'home' ? [serveActionId] : [recActionId];
  const addedAway =
    ctx.servingTeam === 'away' ? [serveActionId] : [recActionId];
  const history = pushUndoSnapshot(
    state,
    `S${pairedServeEval}/R${cleanRecEval}`,
    addedHome,
    addedAway
  );

  let nextMatch = state.match;
  let nextCs;

  if (isAce) {
    const fin = finalizePoint({ ...cs, serveMemory: nextMem }, state.match, ctx.servingTeam);
    nextMatch = fin.nextMatch;
    nextCs = { ...fin.nextCs, history };
  } else {
    nextCs = {
      ...cs,
      serveMemory: nextMem,
      rallyServingTeam: ctx.servingTeam,
      rallyPhase: 'IN_RALLY',
      rallyAttackCount: 0,
      receptionDoneForTeam: cleanRecEval === '/' ? null : ctx.receivingTeam,
      history,
    };
  }

  const nextActions =
    ctx.servingTeam === 'home'
      ? [...state.actions, serveAction]
      : [...state.actions, recAction];
  const nextOact =
    ctx.servingTeam === 'away'
      ? [...state.oact, serveAction]
      : [...state.oact, recAction];

  const finalHomeRoster = syncStartersOnRoster(
    ctx.servingTeam === 'home' ? nextSrvRoster : nextRecRoster,
    nextCs.homeLineup
  );
  const finalAwayRoster = syncStartersOnRoster(
    ctx.servingTeam === 'away' ? nextSrvRoster : nextRecRoster,
    nextCs.awayLineup
  );

  return {
    ...state,
    players: finalHomeRoster,
    opp: finalAwayRoster,
    match: nextMatch,
    actions: nextActions,
    oact: nextOact,
    lineup: legacyLineupFromP(nextCs.homeLineup),
    oppLineup: legacyLineupFromP(nextCs.awayLineup),
    clickScout: nextCs,
  };
}

/**
 * Enregistre une attaque en cours d'échange :
 * - Le point de départ est déterminé automatiquement par le couloir d'attaque du joueur
 *   ('4', '3', '2', 'pipe', 'back1')
 * - Le seul point cliqué est l'arrivée de l'attaque
 * - Si '#', '/' ou '=' : clôture l'échange, met à jour le score et effectue le side-out / rotation
 * - Si '+' ou '0' : l'échange continue immédiatement.
 */
export function recordAttack(
  state,
  {
    attackerTeam = 'home',
    attackerNum,
    attackSlot = '4',
    endSvgPoint,
    evaluation = '#',
    startSvgOverride = null,
  }
) {
  const cs = state.clickScout;
  const defenderTeam = attackerTeam === 'away' ? 'home' : 'away';
  const cleanEval = ['#', '+', '0', '/', '='].includes(evaluation) ? evaluation : '0';

  const attackerSide = courtSideForTeam(attackerTeam, cs.courtFlipped);
  const originMeta =
    FIXED_ATTACK_ORIGINS_LOCAL[attackSlot] || FIXED_ATTACK_ORIGINS_LOCAL['4'];
  const startSvg = startSvgOverride || localToSvg(originMeta, attackerSide);
  const defenderSide = attackerSide === 'left' ? 'right' : 'left';
  const effectiveEnd =
    endSvgPoint || localToSvg({ depth: 3.5, width: 4.5 }, defenderSide);

  const traj = buildTrajectoryPayload(startSvg, effectiveEnd, attackerTeam, cs.courtFlipped);
  const isK1 =
    cs.receptionDoneForTeam === attackerTeam && Number(cs.rallyAttackCount) === 0;
  const phase = isK1 ? 'K1' : 'K2';

  const rosterKey = attackerTeam === 'away' ? 'opp' : 'players';
  const { player: attPlayer, roster: updatedRoster } = findOrMakeRosterPlayer(
    state[rosterKey],
    attackerNum,
    attackerTeam
  );

  const isTerminal = ['#', '/', '='].includes(cleanEval);
  const winnerTeam =
    cleanEval === '#' ? attackerTeam : isTerminal ? defenderTeam : null;
  const scCode = winnerTeam ? (winnerTeam === 'home' ? 'u' : 'o') : undefined;

  const actionId = makeId('att');
  const now = new Date().toISOString();
  const attRot = attackerTeam === 'away' ? cs.awaySetterPos : cs.homeSetterPos;
  const defRot = defenderTeam === 'away' ? cs.awaySetterPos : cs.homeSetterPos;

  const attackAction = {
    id: actionId,
    pid: attPlayer.id,
    num: Number(attackerNum) || attPlayer.num,
    k: 'ATT',
    r: `ATT${cleanEval}`,
    set: state.match.set,
    ts: now,
    ...(scCode ? { sc: scCode } : {}),
    z: `P${originMeta.zone}`,
    attack_slot: attackSlot,
    phase,
    rot: attRot,
    opp_rot: defRot,
    rally_id: cs.rallyId,
    ...traj,
    // Force start_zone sur le couloir fixe canonique ('4', '3', '2', '8' pour Pipe, '9' pour Arrière 1)
    start_zone: originMeta.zone,
  };

  const addedHome = attackerTeam === 'home' ? [actionId] : [];
  const addedAway = attackerTeam === 'away' ? [actionId] : [];
  const history = pushUndoSnapshot(
    state,
    `ATT${cleanEval} #${attackerNum}`,
    addedHome,
    addedAway
  );

  let nextMatch = state.match;
  let nextCs;

  if (isTerminal && winnerTeam) {
    const fin = finalizePoint(cs, state.match, winnerTeam);
    nextMatch = fin.nextMatch;
    nextCs = { ...fin.nextCs, history };
  } else {
    nextCs = {
      ...cs,
      rallyPhase: 'IN_RALLY',
      rallyAttackCount: (Number(cs.rallyAttackCount) || 0) + 1,
      receptionDoneForTeam: null,
      history,
    };
  }

  return {
    ...state,
    players:
      attackerTeam === 'home'
        ? syncStartersOnRoster(updatedRoster, nextCs.homeLineup)
        : syncStartersOnRoster(state.players, nextCs.homeLineup),
    opp:
      attackerTeam === 'away'
        ? syncStartersOnRoster(updatedRoster, nextCs.awayLineup)
        : syncStartersOnRoster(state.opp, nextCs.awayLineup),
    match: nextMatch,
    actions: attackerTeam === 'home' ? [...state.actions, attackAction] : state.actions,
    oact: attackerTeam === 'away' ? [...state.oact, attackAction] : state.oact,
    lineup: legacyLineupFromP(nextCs.homeLineup),
    oppLineup: legacyLineupFromP(nextCs.awayLineup),
    clickScout: nextCs,
  };
}

/**
 * Enregistre une Faute Diverse (`DIV=`) pour une équipe (avec numéro de joueur optionnel) :
 * termine immédiatement l'échange, donne +1 à l'autre équipe et applique le side-out.
 */
export function recordDirectFault(state, { faultTeam = 'home', playerNum: faultPlayerNum = null, subtype = '' }) {
  const cs = state.clickScout;
  const winnerTeam = faultTeam === 'away' ? 'home' : 'away';
  const rosterKey = faultTeam === 'away' ? 'opp' : 'players';

  let pid = faultTeam === 'away' ? 'adv' : 'team';
  let nextRoster = state[rosterKey];
  const cleanNum = Number(faultPlayerNum) || 0;
  if (cleanNum > 0) {
    const found = findOrMakeRosterPlayer(state[rosterKey], cleanNum, faultTeam);
    pid = found.player.id;
    nextRoster = found.roster;
  }

  const actionId = makeId('div');
  const now = new Date().toISOString();
  const faultRot = faultTeam === 'away' ? cs.awaySetterPos : cs.homeSetterPos;

  const divAction = {
    id: actionId,
    pid,
    num: cleanNum > 0 ? cleanNum : '',
    k: 'DIV',
    r: 'DIV=',
    set: state.match.set,
    ts: now,
    sc: winnerTeam === 'home' ? 'u' : 'o',
    rot: faultRot,
    fault_subtype: subtype || null,
    rally_id: cs.rallyId,
  };

  const addedHome = faultTeam === 'home' ? [actionId] : [];
  const addedAway = faultTeam === 'away' ? [actionId] : [];
  const history = pushUndoSnapshot(
    state,
    `Faute div. ${faultTeam === 'away' ? 'Adv' : 'Nous'}${cleanNum ? ` #${cleanNum}` : ''}`,
    addedHome,
    addedAway
  );

  const { nextMatch, nextCs } = finalizePoint(cs, state.match, winnerTeam);

  return {
    ...state,
    players:
      faultTeam === 'home'
        ? syncStartersOnRoster(nextRoster, nextCs.homeLineup)
        : syncStartersOnRoster(state.players, nextCs.homeLineup),
    opp:
      faultTeam === 'away'
        ? syncStartersOnRoster(nextRoster, nextCs.awayLineup)
        : syncStartersOnRoster(state.opp, nextCs.awayLineup),
    match: nextMatch,
    actions: faultTeam === 'home' ? [...state.actions, divAction] : state.actions,
    oact: faultTeam === 'away' ? [...state.oact, divAction] : state.oact,
    lineup: legacyLineupFromP(nextCs.homeLineup),
    oppLineup: legacyLineupFromP(nextCs.awayLineup),
    clickScout: {
      ...nextCs,
      history,
    },
  };
}

/** Effectue un changement de joueur sur le terrain (avec création à la volée si nouveau numéro). */
export function applyTeamSubstitution(
  state,
  { teamKey = 'home', outNum, inNum, inRole = null, inName = '' }
) {
  const cleanOut = Number(outNum) || 0;
  const cleanIn = Number(inNum) || 0;
  if (!cleanOut || !cleanIn || cleanOut === cleanIn) return state;

  const cs = state.clickScout;
  const lineupKey = teamKey === 'away' ? 'awayLineup' : 'homeLineup';
  const rosterKey = teamKey === 'away' ? 'opp' : 'players';
  const curLineup = cs[lineupKey];

  // Si c'est le libéro actuellement visible qui a été cliqué, remplace le central titulaire associé
  const outPlayerInLineup = COURT_POSITIONS.some((pos) => Number(curLineup[pos]) === cleanOut);
  let actualOut = cleanOut;
  if (!outPlayerInLineup) {
    const view = computeCourtViewModel(state);
    const onCourt = teamKey === 'away' ? view.awayOnCourt : view.homeOnCourt;
    const libSlot = COURT_POSITIONS.find((pos) => Number(onCourt[pos]?.number) === cleanOut);
    if (libSlot && onCourt[libSlot]?.replacedNumber) {
      actualOut = Number(onCourt[libSlot].replacedNumber);
    }
  }

  const outRecord = (state[rosterKey] || []).find((p) => playerNum(p) === actualOut);
  let nextRoster = [...(state[rosterKey] || [])];
  const existingIdx = nextRoster.findIndex((p) => playerNum(p) === cleanIn);
  const resolvedRole = normalizePlayerRole(inRole || outRecord?.role || 'universal');

  if (existingIdx >= 0) {
    const cur = nextRoster[existingIdx];
    nextRoster[existingIdx] = {
      ...cur,
      role:
        inRole || normalizePlayerRole(cur.role) === 'universal'
          ? resolvedRole
          : normalizePlayerRole(cur.role),
      first: inName ? inName.split(/\s+/)[0] : cur.first,
      name: inName ? inName.split(/\s+/).slice(1).join(' ') : cur.name,
    };
  } else {
    const parts = String(inName || '').trim().split(/\s+/).filter(Boolean);
    nextRoster.push({
      id: `${teamKey === 'away' ? 'opp' : 'us'}_sub_${cleanIn}`,
      num: cleanIn,
      first: parts[0] || (teamKey === 'away' ? 'Adv' : 'Joueur'),
      name: parts.slice(1).join(' '),
      role: resolvedRole,
      starter: true,
    });
  }

  const history = pushUndoSnapshot(state, `Changement #${actualOut} → #${cleanIn}`);
  const nextLineup = substitute(curLineup, actualOut, cleanIn);
  const setterPosKey = teamKey === 'away' ? 'awaySetterPos' : 'homeSetterPos';
  const nextSetterPos = detectSetterRotation(nextLineup, nextRoster, cs[setterPosKey]);
  const syncedRoster = syncStartersOnRoster(nextRoster, nextLineup);

  return {
    ...state,
    [rosterKey]: syncedRoster,
    lineup: teamKey === 'home' ? legacyLineupFromP(nextLineup) : state.lineup,
    oppLineup: teamKey === 'away' ? legacyLineupFromP(nextLineup) : state.oppLineup,
    clickScout: {
      ...cs,
      [lineupKey]: nextLineup,
      [setterPosKey]: nextSetterPos,
      history,
    },
  };
}

/** Annule la dernière étape (action simple, couple service+réception, changement ou fin de point). */
export function undoClickScout(state) {
  const history = state?.clickScout?.history || [];
  if (!history.length) return state;

  const last = history[history.length - 1];
  const restHistory = history.slice(0, -1);
  const removeHome = new Set((last.addedHomeIds || []).map(String));
  const removeAway = new Set((last.addedAwayIds || []).map(String));

  const restoredCs = {
    ...last.clickScout,
    history: restHistory,
  };

  return {
    ...state,
    match: last.match,
    players: last.players || state.players,
    opp: last.opp || state.opp,
    actions: (state.actions || []).filter((a) => !removeHome.has(String(a?.id))),
    oact: (state.oact || []).filter((a) => !removeAway.has(String(a?.id))),
    lineup: legacyLineupFromP(restoredCs.homeLineup),
    oppLineup: legacyLineupFromP(restoredCs.awayLineup),
    clickScout: restoredCs,
  };
}

/** Balle remise à rejouer : efface les touches de l'échange en cours sans modifier ni score ni rotations. */
export function replayCurrentRally(state) {
  const cs = state.clickScout;
  if (cs.rallyPhase !== 'IN_RALLY') return state;

  const curRallyId = cs.rallyId;
  const removedHome = (state.actions || [])
    .filter((a) => a?.rally_id === curRallyId)
    .map((a) => a.id);
  const removedAway = (state.oact || [])
    .filter((a) => a?.rally_id === curRallyId)
    .map((a) => a.id);

  return {
    ...state,
    actions: (state.actions || []).filter((a) => a?.rally_id !== curRallyId),
    oact: (state.oact || []).filter((a) => a?.rally_id !== curRallyId),
    clickScout: {
      ...cs,
      servingTeam: cs.rallyServingTeam || cs.servingTeam,
      rallyPhase: 'PRE_SERVE',
      rallyId: makeId('rally'),
      rallyAttackCount: 0,
      receptionDoneForTeam: null,
      history: (cs.history || []).filter(
        (h) =>
          !(h.addedHomeIds || []).some((id) => removedHome.includes(id)) &&
          !(h.addedAwayIds || []).some((id) => removedAway.includes(id))
      ),
    },
  };
}

/** Rotation manuelle (+1 horaire ou -1 anti-horaire) d'une équipe pour corriger un décalage. */
export function manualRotateTeam(state, teamKey = 'home', dir = 1) {
  const cs = state.clickScout;
  const lineupKey = teamKey === 'away' ? 'awayLineup' : 'homeLineup';
  const posKey = teamKey === 'away' ? 'awaySetterPos' : 'homeSetterPos';
  const history = pushUndoSnapshot(state, `Rotation manuelle ${teamKey}`);

  let nextLineup = cs[lineupKey];
  if (dir >= 0) {
    nextLineup = rotateLineup(nextLineup);
  } else {
    // 5 rotations horaires = 1 rotation anti-horaire
    for (let i = 0; i < 5; i += 1) nextLineup = rotateLineup(nextLineup);
  }
  const nextPos = rotateSetterPos(cs[posKey], dir >= 0 ? 1 : -1) || 'P1';

  return {
    ...state,
    lineup: teamKey === 'home' ? legacyLineupFromP(nextLineup) : state.lineup,
    oppLineup: teamKey === 'away' ? legacyLineupFromP(nextLineup) : state.oppLineup,
    clickScout: {
      ...cs,
      [lineupKey]: nextLineup,
      [posKey]: nextPos,
      history,
    },
  };
}

/** Bascule manuellement l'équipe qui a le service (en début de set ou après correction arbitre). */
export function setServingTeam(state, servingTeam) {
  const target = servingTeam === 'away' ? 'away' : 'home';
  if (state.clickScout.servingTeam === target && state.clickScout.rallyPhase === 'PRE_SERVE') {
    return state;
  }
  const history = pushUndoSnapshot(state, `Service → ${target}`);
  return {
    ...state,
    clickScout: {
      ...state.clickScout,
      servingTeam: target,
      rallyServingTeam: target,
      rallyPhase: 'PRE_SERVE',
      rallyAttackCount: 0,
      receptionDoneForTeam: null,
      history,
    },
  };
}

/** Inverse les deux côtés du terrain horizontal (changement de camp). */
export function toggleCourtSides(state) {
  return {
    ...state,
    clickScout: {
      ...state.clickScout,
      courtFlipped: !state.clickScout.courtFlipped,
    },
  };
}

/** Ajustement manuel du score (+1 / -1). */
export function adjustTeamScore(state, teamKey = 'home', delta = 1) {
  const setIdx = Math.max(0, (Number(state.match.set) || 1) - 1);
  const history = pushUndoSnapshot(state, `Score ${teamKey} ${delta > 0 ? '+1' : '-1'}`);
  const sideField = teamKey === 'away' ? 'o' : 'u';
  const scores = state.match.scores.map((s, idx) =>
    idx === setIdx
      ? { ...s, [sideField]: Math.max(0, (Number(s[sideField]) || 0) + delta) }
      : s
  );
  return {
    ...state,
    match: { ...state.match, scores },
    clickScout: { ...state.clickScout, history },
  };
}

/** Clôture le set en cours et prépare le set suivant (alternance du 1er serveur + changement de côté). */
export function startNextSet(state) {
  if (state.match.scores.length >= 5) return state;
  const history = pushUndoSnapshot(state, `Fin du set ${state.match.set}`);
  const curIdx = state.match.set - 1;
  const nextSetNum = state.match.scores.length + 1;
  const scores = state.match.scores.map((s, idx) =>
    idx === curIdx ? { ...s, end: new Date().toISOString() } : s
  );
  scores.push({ u: 0, o: 0 });

  const firstSet1 = state.clickScout.firstServerSet1 === 'away' ? 'away' : 'home';
  const other = firstSet1 === 'away' ? 'home' : 'away';
  const nextServer = nextSetNum % 2 === 1 ? firstSet1 : other;

  return {
    ...state,
    match: {
      ...state.match,
      set: nextSetNum,
      scores,
    },
    clickScout: {
      ...state.clickScout,
      servingTeam: nextServer,
      rallyServingTeam: nextServer,
      rallyPhase: 'PRE_SERVE',
      rallyId: makeId('rally'),
      rallyAttackCount: 0,
      receptionDoneForTeam: null,
      courtFlipped: !state.clickScout.courtFlipped,
      history,
    },
  };
}

/**
 * Enregistre la configuration complète des deux équipes (effectifs, postes, 6 de départ P1..P6,
 * libéros et premier serveur) depuis la fenêtre « Six & Postes ».
 */
export function applyMatchLineupSetup(
  state,
  {
    homeName,
    awayName,
    homeRoster,
    awayRoster,
    homeLineup,
    awayLineup,
    homeLibero,
    awayLibero,
    liberoAutoHome = true,
    liberoAutoAway = true,
    servingTeam = null,
  }
) {
  const history = pushUndoSnapshot(state, 'Configuration Six & Postes');
  const normHomeLineup = normalizeLineup(homeLineup || state.clickScout.homeLineup);
  const normAwayLineup = normalizeLineup(awayLineup || state.clickScout.awayLineup);
  const nextPlayers = syncStartersOnRoster(homeRoster || state.players, normHomeLineup);
  const nextOpp = syncStartersOnRoster(awayRoster || state.opp, normAwayLineup);

  const homeSetterPos = detectSetterRotation(
    normHomeLineup,
    nextPlayers,
    state.clickScout.homeSetterPos
  );
  const awaySetterPos = detectSetterRotation(
    normAwayLineup,
    nextOpp,
    state.clickScout.awaySetterPos
  );

  const nextServing =
    servingTeam === 'away' || servingTeam === 'home'
      ? servingTeam
      : state.clickScout.servingTeam;

  const isStartOfSet1 =
    state.match.set === 1 &&
    (state.match.scores?.[0]?.u || 0) === 0 &&
    (state.match.scores?.[0]?.o || 0) === 0;

  return {
    ...state,
    players: nextPlayers,
    opp: nextOpp,
    match: {
      ...state.match,
      us: String(homeName ?? state.match.us).trim() || state.match.us,
      opp: String(awayName ?? state.match.opp).trim() || state.match.opp,
    },
    lineup: legacyLineupFromP(normHomeLineup),
    oppLineup: legacyLineupFromP(normAwayLineup),
    clickScout: {
      ...state.clickScout,
      firstServerSet1: isStartOfSet1 ? nextServing : state.clickScout.firstServerSet1,
      servingTeam: nextServing,
      rallyServingTeam:
        state.clickScout.rallyPhase === 'PRE_SERVE'
          ? nextServing
          : state.clickScout.rallyServingTeam,
      homeLineup: normHomeLineup,
      awayLineup: normAwayLineup,
      homeSetterPos: normalizeRotationCode(homeSetterPos),
      awaySetterPos: normalizeRotationCode(awaySetterPos),
      homeLibero: Number(homeLibero) || null,
      awayLibero: Number(awayLibero) || null,
      liberoAuto: {
        home: Boolean(liberoAutoHome),
        away: Boolean(liberoAutoAway),
      },
      history,
    },
  };
}

/** Met à jour une consigne / hypothèse du Plan de Jeu pour un joueur adverse. */
export function updatePlayerGamePlanExpectation(state, oppPlayerNum, patch = {}) {
  const key = String(oppPlayerNum || '').trim();
  if (!key) return state;
  const current = state.gamePlan?.[key] || {};
  return {
    ...state,
    gamePlan: {
      ...(state.gamePlan || {}),
      [key]: {
        ...current,
        ...patch,
      },
    },
  };
}
