// ============================================================================
// Modèle de consultation unique du Direct.
// Convertit la saisie tactile Fast Direct (grille ou Click & Scout) vers les
// tableaux avancés, le banc, le comparatif et le Plan de Jeu en direct, sans
// fabriquer les informations non saisies.
// ============================================================================

import { classifyAttackDirection } from '../../../utils/gamePlan.js';
import { fromDv100Coords } from '../../../utils/courtGeometry.js';
import { normalizeResultForKind, normalizeServeType } from '../../../utils/trajectory.js';

export const POSITION_GROUPS = [
  { key: 'outside', label: 'R4', fullLabel: 'Réceptionneurs (R4)', short: 'R4' },
  { key: 'middle', label: 'Centraux', fullLabel: 'Centraux', short: 'CEN' },
  { key: 'opposite', label: 'Pointus', fullLabel: 'Pointus', short: 'POI' },
  { key: 'setter', label: 'Passeurs', fullLabel: 'Passeurs', short: 'PAS' },
  { key: 'libero', label: 'Libéros', fullLabel: 'Libéros', short: 'LIB' },
];

const ROLE_ALIASES = {
  outside: 'outside',
  outside_hitter: 'outside',
  outsidehitter: 'outside',
  receptionneur: 'outside',
  receptionneuse: 'outside',
  recep: 'outside',
  r4: 'outside',
  middle: 'middle',
  middle_blocker: 'middle',
  central: 'middle',
  centrale: 'middle',
  opposite: 'opposite',
  opposite_hitter: 'opposite',
  pointu: 'opposite',
  pointue: 'opposite',
  setter: 'setter',
  passeur: 'setter',
  passeuse: 'setter',
  libero: 'libero',
  liberos: 'libero',
  universal: 'universal',
  polyvalent: 'universal',
};

function normalizeText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_');
}

/** Normalise les libellés français et anglais de poste. */
export function normalizePlayerRole(role) {
  return ROLE_ALIASES[normalizeText(role)] || 'universal';
}

export function roleLabel(role) {
  const normalized = normalizePlayerRole(role);
  return POSITION_GROUPS.find((group) => group.key === normalized)?.label || 'Polyvalents';
}

function playerFullName(player) {
  const first = String(player?.first || '').trim();
  const last = String(player?.name || player?.last_name || '').trim();
  if (first || last) return `${first} ${last}`.trim();
  return String(player?.player_name || player?.display_name || '').trim();
}

function playerNumber(player) {
  return Number(player?.num ?? player?.number ?? player?.player_number ?? 0) || 0;
}

/** Fiche équipe complétée par les rôles des fiches et de Match live. */
export function buildTeamConfig(players = [], team = null) {
  const byNumber = new Map();
  const add = (player) => {
    const number = playerNumber(player);
    if (!number) return;
    const existing = byNumber.get(number);
    const incomingRole = normalizePlayerRole(player?.role);
    const role =
      incomingRole === 'universal' && existing?.role && existing.role !== 'universal'
        ? existing.role
        : incomingRole;
    byNumber.set(number, {
      number,
      name: playerFullName(player) || existing?.name || '',
      role,
      starter: Boolean(player?.starter ?? existing?.starter),
    });
  };

  (Array.isArray(team?.players) ? team.players : []).forEach(add);
  (Array.isArray(players) ? players : []).forEach(add);

  const roster = [...byNumber.values()].sort((a, b) => a.number - b.number);
  const libero = roster.find((player) => player.role === 'libero')?.number || null;
  return { roster, libero, liberoFor: null };
}

/** Convertit une action tactile vers la structure lue par les tableaux avancés. */
export function statsActionToAdvanced(action, side = 'home') {
  if (!action) return null;
  const category = String(action.k || '').trim().toUpperCase();
  const actionCode = {
    S: 'S',
    ATT: 'A',
    C: 'B',
    R: 'R',
    D: 'D',
    REL: 'E',
    P: 'E',
  }[category];
  if (!actionCode) return null;

  const notation = String(action.r || '').trim();
  const zone = String(action.start_zone || action.z || '').replace(/^P/i, '').trim();
  const endZone = String(action.end_zone || '').replace(/^P/i, '').trim();
  const id = `${side === 'away' ? 'away' : 'home'}_${action.id || `${action.pid}_${action.set}_${action.ts}`}`;
  const serveDvType =
    actionCode === 'S' && action.serve_type
      ? action.serve_type === 'float'
        ? 'Q'
        : 'M'
      : null;

  return {
    id,
    uid: id,
    action_index: Number(action.index) || 0,
    team: side === 'away' ? 'away' : 'home',
    player_number: Number(action.num) || 0,
    action: actionCode,
    evaluation: notation ? notation.slice(-1) : '',
    type: serveDvType,
    start_zone: zone || null,
    end_zone: endZone || null,
    start_subzone: action.start_subzone || null,
    end_subzone: action.end_subzone || null,
    start_x: action.start_x ?? null,
    start_y: action.start_y ?? null,
    end_x: action.end_x ?? null,
    end_y: action.end_y ?? null,
    rotation: action.rot ? String(action.rot).replace(/^P/i, '') : null,
    phase: action.phase || null,
    attack_slot: action.attack_slot || null,
    set_number: Number(action.set) || 1,
    timestamp: action.ts || null,
    statsCategory: category,
    statsNotation: notation,
    statsId: action.id,
    statsPlayerId: action.pid,
    rawAction: action,
  };
}

/** Toutes les actions statistiques, notre équipe puis adversaire. */
export function buildAdvancedActions(statsState) {
  const home = (Array.isArray(statsState?.actions) ? statsState.actions : [])
    .map((action, index) => statsActionToAdvanced({ ...action, index }, 'home'))
    .filter(Boolean);
  const away = (Array.isArray(statsState?.oact) ? statsState.oact : [])
    .map((action, index) => statsActionToAdvanced({ ...action, index }, 'away'))
    .filter(Boolean);
  return [...home, ...away];
}

export function availableSets(statsState) {
  const values = [
    ...(statsState?.actions || []).map((action) => Number(action.set)),
    ...(statsState?.oact || []).map((action) => Number(action.set)),
    ...(statsState?.match?.scores || []).map((_, index) => index + 1),
  ].filter((value) => Number.isFinite(value) && value > 0);
  return [...new Set(values)].sort((a, b) => a - b);
}

export function currentSet(statsState) {
  return Math.max(1, Number(statsState?.match?.set) || 1);
}

function pct(part, total) {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : null;
}

function notationValue(action) {
  return String(action?.r || '').trim().slice(-1);
}

function emptyPlayerStats(player) {
  return {
    number: playerNumber(player),
    name: playerFullName(player),
    role: normalizePlayerRole(player?.role),
    starter: Boolean(player?.starter),
    onCourt: Boolean(player?.starter),
    reception: { total: 0, perfect: 0, positive: 0, errors: 0 },
    attack: { total: 0, kills: 0, blocked: 0, errors: 0 },
    block: { total: 0, points: 0, errors: 0 },
    defense: { total: 0, perfect: 0, errors: 0 },
    faults: { total: 0, serve: 0, attack: 0, reception: 0, block: 0, defense: 0, other: 0 },
    points: 0,
  };
}

/**
 * Agrège les statistiques d'une équipe par joueur.
 * Efficacités identiques au rapport avancé :
 * attaque = (# - / - =) / total ; réception = (# + + - =) / total.
 */
export function buildPlayerStats(statsState, side = 'home', setFilter = 'all', fallbackPlayers = []) {
  const isAway = side === 'away';
  const players = isAway ? statsState?.opp : statsState?.players;
  const actions = isAway ? statsState?.oact : statsState?.actions;
  const map = new Map();

  const addPlayer = (player) => {
    const number = playerNumber(player);
    if (!number) return;
    const existing = map.get(number);
    const role = normalizePlayerRole(player?.role);
    map.set(number, existing
      ? {
          ...existing,
          name: existing.name || playerFullName(player),
          role: existing.role === 'universal' ? role : existing.role,
          starter: existing.starter || Boolean(player?.starter),
        }
      : emptyPlayerStats(player));
  };

  (Array.isArray(players) ? players : []).forEach(addPlayer);
  (Array.isArray(fallbackPlayers) ? fallbackPlayers : []).forEach(addPlayer);

  (Array.isArray(actions) ? actions : []).forEach((action) => {
    if (setFilter !== 'all' && Number(action?.set) !== Number(setFilter)) return;
    const number = Number(action?.num) || 0;
    if (!number) return;
    if (!map.has(number)) map.set(number, emptyPlayerStats({ num: number }));
    const row = map.get(number);
    const category = String(action?.k || '').trim().toUpperCase();
    const value = notationValue(action);

    if (category === 'S') {
      row.faults.serve += value === '=' ? 1 : 0;
      if (value === '#') row.points += 1;
    } else if (category === 'R') {
      row.reception.total += 1;
      row.reception.perfect += value === '#' ? 1 : 0;
      row.reception.positive += ['#', '+'].includes(value) ? 1 : 0;
      row.reception.errors += value === '=' ? 1 : 0;
      row.faults.reception += value === '=' ? 1 : 0;
    } else if (category === 'ATT') {
      row.attack.total += 1;
      row.attack.kills += value === '#' ? 1 : 0;
      row.attack.blocked += value === '/' ? 1 : 0;
      row.attack.errors += value === '=' ? 1 : 0;
      row.faults.attack += value === '=' ? 1 : 0;
      if (value === '#') row.points += 1;
    } else if (category === 'C') {
      row.block.total += 1;
      row.block.points += value === '#' ? 1 : 0;
      row.block.errors += value === '=' ? 1 : 0;
      row.faults.block += value === '=' ? 1 : 0;
      if (value === '#') row.points += 1;
    } else if (category === 'D') {
      row.defense.total += 1;
      row.defense.perfect += value === '#' ? 1 : 0;
      row.defense.errors += value === '=' ? 1 : 0;
      row.faults.defense += value === '=' ? 1 : 0;
    } else if (category === 'DIV') {
      row.faults.other += 1;
    }
  });

  return [...map.values()]
    .map((row) => {
      row.faults.total =
        row.faults.serve +
        row.faults.attack +
        row.faults.reception +
        row.faults.block +
        row.faults.defense +
        row.faults.other;
      row.reception.positivePct = pct(row.reception.positive, row.reception.total);
      row.reception.efficiency = row.reception.total
        ? pct(
            row.reception.perfect + row.reception.positive - row.reception.errors,
            row.reception.total
          )
        : null;
      row.attack.killPct = pct(row.attack.kills, row.attack.total);
      row.attack.efficiency = row.attack.total
        ? pct(row.attack.kills - row.attack.blocked - row.attack.errors, row.attack.total)
        : null;
      row.block.efficiency = row.block.total
        ? pct(row.block.points - row.block.errors, row.block.total)
        : null;
      row.defense.successPct = pct(row.defense.perfect, row.defense.total);
      row.differential = row.points - row.faults.total;
      return row;
    })
    .sort((a, b) => b.number - a.number);
}

/** Regroupe les joueurs dans l'ordre des cinq postes du comparatif. */
export function groupPlayersByPosition(players = []) {
  const groups = POSITION_GROUPS.map((position) => ({ ...position, players: [] }));
  const unassigned = [];
  for (const player of players) {
    const group = groups.find((item) => item.key === normalizePlayerRole(player.role));
    if (group) group.players.push(player);
    else unassigned.push(player);
  }
  groups.forEach((group) => {
    group.players.sort((a, b) => {
      if (a.starter !== b.starter) return a.starter ? -1 : 1;
      return b.number - a.number;
    });
  });
  return unassigned.length
    ? [...groups, { key: 'unassigned', label: 'À classer', fullLabel: 'Joueurs sans poste', short: '?', players: unassigned }]
    : groups;
}


export function teamSummary(players, statsState, side = 'home', setFilter = 'all') {
  const actions = side === 'away' ? statsState?.oact : statsState?.actions;
  const sets = statsState?.match?.scores || [];
  const score =
    setFilter === 'all'
      ? sets.reduce(
          (total, item) => ({
            us: total.us + (Number(item?.u) || 0),
            opp: total.opp + (Number(item?.o) || 0),
          }),
          { us: 0, opp: 0 }
        )
      : {
          us: Number(sets[Number(setFilter) - 1]?.u) || 0,
          opp: Number(sets[Number(setFilter) - 1]?.o) || 0,
        };
  const relevant = (Array.isArray(actions) ? actions : []).filter(
    (action) => setFilter === 'all' || Number(action?.set) === Number(setFilter)
  );
  const sum = (category, values) =>
    relevant.filter(
      (action) =>
        String(action?.k || '').toUpperCase() === category &&
        values.includes(notationValue(action))
    ).length;
  const count = (category) =>
    relevant.filter((action) => String(action?.k || '').toUpperCase() === category).length;

  const attackTotal = count('ATT');
  const attackKills = sum('ATT', ['#']);
  const attackBlocked = sum('ATT', ['/']);
  const attackErrors = sum('ATT', ['=']);
  const receptionTotal = count('R');
  const receptionPositive = sum('R', ['#', '+']);
  const receptionErrors = sum('R', ['=']);
  const blockTotal = count('C');
  const blockPoints = sum('C', ['#']);
  const defenseTotal = count('D');
  const defenseSuccess = sum('D', ['#']);
  const faults = relevant.filter((action) => notationValue(action) === '=').length;

  return {
    ...score,
    players,
    attack: {
      total: attackTotal,
      kills: attackKills,
      killPct: pct(attackKills, attackTotal),
      efficiency: attackTotal
        ? pct(attackKills - attackBlocked - attackErrors, attackTotal)
        : null,
    },
    reception: {
      total: receptionTotal,
      positive: receptionPositive,
      positivePct: pct(receptionPositive, receptionTotal),
      efficiency: receptionTotal
        ? pct(receptionPositive - receptionErrors, receptionTotal)
        : null,
    },
    block: { total: blockTotal, points: blockPoints, efficiency: pct(blockPoints, blockTotal) },
    defense: {
      total: defenseTotal,
      success: defenseSuccess,
      successPct: pct(defenseSuccess, defenseTotal),
    },
    faults,
    servePoints: sum('S', ['#']),
  };
}


function alertId(parts) {
  return parts.map((part) => String(part || '').toLowerCase()).join('_');
}

/**
 * Alertes tactiques calculées uniquement sur les données réellement saisies.
 * Le nombre d'actions ayant produit chaque chiffre est toujours exposé.
 */
export function buildTacticalAlerts({ statsState, homeTeam, awayTeam, setFilter = 'all' } = {}) {
  const homePlayers = buildPlayerStats(statsState, 'home', setFilter);
  const awayPlayers = buildPlayerStats(statsState, 'away', setFilter);
  const alerts = [];

  const opponentAttackers = awayPlayers
    .filter((player) => player.attack.total >= 3)
    .sort((a, b) => (b.attack.killPct || 0) - (a.attack.killPct || 0));
  if (opponentAttackers[0] && (opponentAttackers[0].attack.killPct || 0) >= 45) {
    const player = opponentAttackers[0];
    alerts.push({
      id: alertId(['opponent_attack', player.number]),
      severity: (player.attack.killPct || 0) >= 60 ? 'critical' : 'warning',
      scope: 'Adversaire',
      badge: 'ATTAQUE ADVERSE',
      title: `#${player.number} ${player.name || ''}`.trim(),
      metric: `${player.attack.killPct}%`,
      metricLabel: `d'attaques gagnantes sur ${player.attack.total}`,
    });
  }

  const opponentReceivers = awayPlayers
    .filter((player) => player.reception.total >= 3)
    .sort(
      (a, b) =>
        (a.reception.positivePct ?? 100) - (b.reception.positivePct ?? 100) ||
        b.reception.errors - a.reception.errors
    );
  if (
    opponentReceivers[0] &&
    ((opponentReceivers[0].reception.positivePct ?? 100) <= 45 ||
      opponentReceivers[0].reception.errors >= 2)
  ) {
    const player = opponentReceivers[0];
    alerts.push({
      id: alertId(['serve_target', player.number]),
      severity:
        (player.reception.positivePct ?? 100) <= 30 || player.reception.errors >= 3
          ? 'critical'
          : 'warning',
      scope: 'Adversaire',
      badge: 'RÉCEPTION ADVERSE',
      title: `#${player.number} ${player.name || ''}`.trim(),
      metric: `${player.reception.positivePct ?? 0}%`,
      metricLabel: `de réceptions positives sur ${player.reception.total}`,
    });
  }

  const ownAttackers = homePlayers
    .filter((player) => player.attack.total >= 3)
    .sort(
      (a, b) =>
        (a.attack.efficiency ?? 0) - (b.attack.efficiency ?? 0) ||
        b.attack.blocked + b.attack.errors - (a.attack.blocked + a.attack.errors)
    );
  if (
    ownAttackers[0] &&
    ((ownAttackers[0].attack.efficiency ?? 0) <= 0 || ownAttackers[0].faults.total >= 3)
  ) {
    const player = ownAttackers[0];
    alerts.push({
      id: alertId(['own_attack', player.number]),
      severity:
        (player.attack.efficiency ?? 0) <= -15 || player.faults.total >= 5
          ? 'critical'
          : 'warning',
      scope: 'Nous',
      badge: 'ATTAQUE ÉQUIPE',
      title: `#${player.number} ${player.name || ''}`.trim(),
      metric: `${player.attack.efficiency ?? 0}%`,
      metricLabel: `d'efficacité sur ${player.attack.total} attaques`,
    });
  }

  const ownReceivers = homePlayers
    .filter((player) => player.reception.total >= 3)
    .sort(
      (a, b) =>
        (a.reception.positivePct ?? 100) - (b.reception.positivePct ?? 100) ||
        b.reception.errors - a.reception.errors
    );
  if (
    ownReceivers[0] &&
    ((ownReceivers[0].reception.positivePct ?? 100) <= 40 ||
      ownReceivers[0].reception.errors >= 2)
  ) {
    const player = ownReceivers[0];
    alerts.push({
      id: alertId(['own_reception', player.number]),
      scope: 'Nous',
      severity:
        (player.reception.positivePct ?? 100) <= 25 || player.reception.errors >= 3
          ? 'critical'
          : 'warning',
      badge: 'RÉCEPTION ÉQUIPE',
      title: `#${player.number} ${player.name || ''}`.trim(),
      metric: `${player.reception.positivePct ?? 0}%`,
      metricLabel: `de réceptions positives sur ${player.reception.total}`,
    });
  }

  const faultLeaders = [
    { players: homePlayers, scope: 'Nous', badge: 'FAUTES ÉQUIPE' },
    { players: awayPlayers, scope: 'Adversaire', badge: 'FAUTES ADVERSE' },
  ];
  faultLeaders.forEach(({ players, scope, badge }) => {
    const player = [...players]
      .filter((row) => row.faults.total >= 3)
      .sort((a, b) => b.faults.total - a.faults.total)[0];
    if (!player) return;
    alerts.push({
      id: alertId(['faults', scope, player.number]),
      severity: player.faults.total >= 5 ? 'critical' : 'warning',
      scope,
      badge,
      title: `#${player.number} ${player.name || ''}`.trim(),
      metric: `${player.faults.total}`,
      metricLabel:
        player.faults.other > 0
          ? `fautes directes dont ${player.faults.other} diverse${player.faults.other > 1 ? 's' : ''}`
          : 'fautes directes',
    });
  });

  const recent = [
    ...(Array.isArray(statsState?.actions) ? statsState.actions : []),
    ...(Array.isArray(statsState?.oact) ? statsState.oact : []),
  ]
    .filter((action) => setFilter === 'all' || Number(action?.set) === Number(setFilter))
    .slice(-10);
  const recentFaults = recent.filter((action) => notationValue(action) === '=').length;
  if (recent.length >= 6 && recentFaults >= 3) {
    alerts.push({
      id: 'recent_fault_series',
      severity: recentFaults >= 5 ? 'critical' : 'warning',
      scope: 'Match',
      badge: 'SÉRIE DE FAUTES',
      title: 'Dernières actions',
      metric: `${recentFaults}`,
      metricLabel: `fautes sur les ${recent.length} dernières actions`,
    });
  }

  const blockLeaders = homePlayers.filter((player) => player.block.points > 0);
  if (blockLeaders.length) {
    const player = blockLeaders.sort((a, b) => b.block.points - a.block.points)[0];
    alerts.push({
      id: alertId(['block_opportunity', player.number]),
      severity: 'opportunity',
      scope: 'Nous',
      badge: 'POINTS AU BLOC',
      title: `#${player.number} ${player.name || ''}`.trim(),
      metric: `${player.block.points}`,
      metricLabel: `points au bloc sur ${player.block.total} interventions`,
    });
  }

  const priority = { critical: 0, warning: 1, opportunity: 2 };
  return alerts.sort((a, b) => priority[a.severity] - priority[b.severity]).slice(0, 6);
}

export function buildLiveBenchModel({ statsState, homeTeam, awayTeam, setFilter = 'all' } = {}) {
  const homeConfig = buildTeamConfig(statsState?.players || [], homeTeam);
  const awayConfig = buildTeamConfig(statsState?.opp || [], awayTeam);
  return {
    homeName: statsState?.match?.us || homeTeam?.name || 'Notre équipe',
    awayName: statsState?.match?.opp || awayTeam?.name || 'Adversaire',
    home: teamSummary(homeConfig.roster, statsState, 'home', setFilter),
    away: teamSummary(awayConfig.roster, statsState, 'away', setFilter),
    alerts: buildTacticalAlerts({ statsState, homeTeam, awayTeam, setFilter }),
  };
}

/**
 * Extrait toutes les flèches de trajectoires (Service & Attaque) capturées en Click & Scout,
 * dans le repère canonique compatible avec `TrajectoryCourt` et `trajectoryAPI.saveShots`.
 */
export function extractTrajectoryShots(
  statsState,
  { setFilter = 'all', sideFilter = 'all', phaseFilter = 'all', rotationFilter = 'all' } = {}
) {
  const shots = [];

  const collect = (list, teamSide) => {
    if (sideFilter !== 'all' && sideFilter !== teamSide) return;
    (Array.isArray(list) ? list : []).forEach((action) => {
      if (!action) return;
      if (setFilter !== 'all' && Number(action.set) !== Number(setFilter)) return;
      const cat = String(action.k || '').trim().toUpperCase();
      if (cat !== 'S' && cat !== 'ATT') return;
      const kind = cat === 'S' ? 'serve' : 'attack';

      if (phaseFilter !== 'all' && kind === 'attack') {
        if (String(action.phase || '').toUpperCase() !== String(phaseFilter).toUpperCase()) {
          return;
        }
      }
      if (rotationFilter !== 'all') {
        const cleanRot = String(action.rot || '').replace(/^P/i, '');
        const wantedRot = String(rotationFilter).replace(/^P/i, '');
        if (cleanRot && cleanRot !== wantedRot) return;
      }

      const start =
        action.canonical_start ||
        fromDv100Coords(action.start_x, action.start_y);
      const end =
        action.canonical_end ||
        fromDv100Coords(action.end_x, action.end_y);
      if (!start || !end) return;

      const rawEval = notationValue(action) || '0';
      shots.push({
        id: action.id,
        team_side: teamSide,
        player_number: Number(action.num) || 0,
        kind,
        start,
        via: null,
        end,
        result: normalizeResultForKind(rawEval, kind),
        serve_type: kind === 'serve' ? normalizeServeType(action.serve_type) : null,
        set_number: Number(action.set) || 1,
        start_zone: String(action.start_zone || action.z || '').replace(/^P/i, '') || null,
        end_zone: String(action.end_zone || '').replace(/^P/i, '') || null,
        end_subzone: action.end_subzone || null,
        attack_slot: action.attack_slot || null,
        phase: action.phase || null,
        rotation: action.rot || null,
        paired_id: action.paired_id || null,
      });
    });
  };

  collect(statsState?.actions, 'home');
  collect(statsState?.oact, 'away');
  return shots;
}

function coneDirectionForShot(shot) {
  const slot = shot.attack_slot || '';
  const startZone =
    slot === '4'
      ? '4'
      : slot === '2' || slot === 'back1'
        ? '2'
        : slot === '3' || slot === 'pipe'
          ? '3'
          : String(shot.start_zone || '');
  const endZone = String(shot.end_zone || '');
  return classifyAttackDirection(startZone, endZone);
}

function evaluateExpectationStatus(total, matchingCount, dominantOtherPct = 0) {
  if (total < 3) return 'pending';
  const matchPct = Math.round((matchingCount / total) * 100);
  if (matchPct >= 50) return 'confirmed';
  if (matchPct <= 33 && dominantOtherPct >= 45) return 'deviation';
  return 'mixed';
}

/**
 * Construit le tableau de bord « Plan de Jeu Live » de l'adversaire :
 * - Cônes d'attaque par joueur et par couloir (4, 2, Centre, Pipe) avec flèches réelles
 * - Tendances de service adverse (zones ciblées, type Smashé/Flottant, cible en réception chez nous)
 * - Confrontation automatique avec les hypothèses du Plan de Jeu (`statsState.gamePlan`).
 */
export function buildLiveOpponentGamePlan({
  statsState,
  homeTeam = null,
  awayTeam = null,
  setFilter = 'all',
  phaseFilter = 'all',
  rotationFilter = 'all',
} = {}) {
  const awayConfig = buildTeamConfig(statsState?.opp || [], awayTeam);
  const awayStats = buildPlayerStats(statsState, 'away', setFilter, awayConfig.roster);
  const oppShots = extractTrajectoryShots(statsState, {
    setFilter,
    sideFilter: 'away',
    phaseFilter,
    rotationFilter,
  });

  // Index des réceptions de notre équipe couplées aux services adverses
  const homeRecByPairedId = new Map();
  (Array.isArray(statsState?.actions) ? statsState.actions : []).forEach((act) => {
    if (act?.k === 'R' && act?.paired_id) {
      homeRecByPairedId.set(String(act.paired_id), act);
    }
  });

  const expectations = statsState?.gamePlan || {};

  const players = awayStats
    .map((p) => {
      const pShots = oppShots.filter((s) => Number(s.player_number) === Number(p.number));
      const serveShots = pShots.filter((s) => s.kind === 'serve');
      const attackShots = pShots.filter((s) => s.kind === 'attack');
      const exp = expectations[String(p.number)] || {};

      // --- Analyse Service du joueur adverse ---
      const serveZones = { '5': 0, '6': 0, '1': 0, short: 0 };
      const serveTypes = { smashed: 0, float: 0 };
      const targetedReceivers = new Map();
      let serveAces = 0;
      let serveFaults = 0;
      let servePositive = 0;

      serveShots.forEach((s) => {
        if (s.result === '#') serveAces += 1;
        else if (s.result === '=') serveFaults += 1;
        if (s.result === '#' || s.result === '+') servePositive += 1;
        const st = s.serve_type === 'float' ? 'float' : 'smashed';
        serveTypes[st] += 1;

        if (s.result !== '=') {
          const ez = String(s.end_zone || '');
          if (['2', '3', '4', '7', '8', '9'].includes(ez)) serveZones.short += 1;
          else if (ez === '5') serveZones['5'] += 1;
          else if (ez === '6') serveZones['6'] += 1;
          else if (ez === '1') serveZones['1'] += 1;
        }

        if (s.id && homeRecByPairedId.has(String(s.id))) {
          const rec = homeRecByPairedId.get(String(s.id));
          const rNum = Number(rec.num) || 0;
          if (rNum) {
            const cur = targetedReceivers.get(rNum) || { num: rNum, total: 0, trouble: 0 };
            cur.total += 1;
            const rv = notationValue(rec);
            if (['=', '-', '/'].includes(rv)) cur.trouble += 1;
            targetedReceivers.set(rNum, cur);
          }
        }
      });

      const inPlayServes =
        serveZones['5'] + serveZones['6'] + serveZones['1'] + serveZones.short;
      const sortedServeZones = Object.entries(serveZones)
        .map(([zone, count]) => ({
          zone,
          count,
          pct: inPlayServes ? Math.round((count / inPlayServes) * 100) : 0,
        }))
        .sort((a, b) => b.count - a.count);

      // --- Analyse Cônes d'Attaque du joueur adverse ---
      const cones = {
        P4: { total: 0, kills: 0, errors: 0, line: 0, cross: 0, cut: 0, middle: 0 },
        P2: { total: 0, kills: 0, errors: 0, line: 0, cross: 0, cut: 0, middle: 0 },
        P3: { total: 0, kills: 0, errors: 0, left: 0, right: 0, center: 0 },
        Pipe: { total: 0, kills: 0, errors: 0, left: 0, right: 0, center: 0 },
      };

      attackShots.forEach((s) => {
        const slot = s.attack_slot || (s.start_zone === '2' ? '2' : s.start_zone === '3' ? '3' : '4');
        const dir = coneDirectionForShot(s);
        const isKill = s.result === '#';
        const isErr = s.result === '=' || s.result === '/';

        if (slot === '4' || slot === 'back5') {
          cones.P4.total += 1;
          if (isKill) cones.P4.kills += 1;
          if (isErr) cones.P4.errors += 1;
          if (dir === 'line') cones.P4.line += 1;
          else if (dir === 'cross') cones.P4.cross += 1;
          else if (dir === 'cut') cones.P4.cut += 1;
          else cones.P4.middle += 1;
        } else if (slot === '2' || slot === 'back1') {
          cones.P2.total += 1;
          if (isKill) cones.P2.kills += 1;
          if (isErr) cones.P2.errors += 1;
          if (dir === 'line') cones.P2.line += 1;
          else if (dir === 'cross') cones.P2.cross += 1;
          else if (dir === 'cut') cones.P2.cut += 1;
          else cones.P2.middle += 1;
        } else if (slot === '3') {
          cones.P3.total += 1;
          if (isKill) cones.P3.kills += 1;
          if (isErr) cones.P3.errors += 1;
          if (dir === 'cross-left') cones.P3.left += 1;
          else if (dir === 'cross-right') cones.P3.right += 1;
          else cones.P3.center += 1;
        } else {
          cones.Pipe.total += 1;
          if (isKill) cones.Pipe.kills += 1;
          if (isErr) cones.Pipe.errors += 1;
          if (dir === 'cross-left') cones.Pipe.left += 1;
          else if (dir === 'cross-right') cones.Pipe.right += 1;
          else cones.Pipe.center += 1;
        }
      });

      // Confrontation Plan de Jeu vs Réalité
      const checks = [];
      if (exp.expectedP4) {
        const matchCnt = cones.P4[exp.expectedP4] || 0;
        const maxOther = Math.max(
          ...['cross', 'line', 'cut', 'middle']
            .filter((k) => k !== exp.expectedP4)
            .map((k) => (cones.P4.total ? Math.round((cones.P4[k] / cones.P4.total) * 100) : 0))
        );
        checks.push({
          key: 'P4',
          expected: exp.expectedP4,
          sample: cones.P4.total,
          actualPct: cones.P4.total ? Math.round((matchCnt / cones.P4.total) * 100) : null,
          status: evaluateExpectationStatus(cones.P4.total, matchCnt, maxOther),
        });
      }
      if (exp.expectedP2) {
        const matchCnt = cones.P2[exp.expectedP2] || 0;
        const maxOther = Math.max(
          ...['cross', 'line', 'cut', 'middle']
            .filter((k) => k !== exp.expectedP2)
            .map((k) => (cones.P2.total ? Math.round((cones.P2[k] / cones.P2.total) * 100) : 0))
        );
        checks.push({
          key: 'P2',
          expected: exp.expectedP2,
          sample: cones.P2.total,
          actualPct: cones.P2.total ? Math.round((matchCnt / cones.P2.total) * 100) : null,
          status: evaluateExpectationStatus(cones.P2.total, matchCnt, maxOther),
        });
      }
      if (exp.expectedServeZone) {
        const matchCnt = serveZones[exp.expectedServeZone] || 0;
        const topOther = sortedServeZones.find((z) => z.zone !== exp.expectedServeZone)?.pct || 0;
        checks.push({
          key: 'ServeZone',
          expected: exp.expectedServeZone,
          sample: inPlayServes,
          actualPct: inPlayServes ? Math.round((matchCnt / inPlayServes) * 100) : null,
          status: evaluateExpectationStatus(inPlayServes, matchCnt, topOther),
        });
      }

      return {
        ...p,
        expectation: exp,
        checks,
        serveShots,
        attackShots,
        servePlan: {
          total: serveShots.length,
          inPlay: inPlayServes,
          aces: serveAces,
          faults: serveFaults,
          positive: servePositive,
          dominantType:
            serveShots.length === 0
              ? null
              : serveTypes.float > serveTypes.smashed
                ? 'float'
                : 'smashed',
          serveTypes,
          zones: sortedServeZones,
          topReceiverTarget: [...targetedReceivers.values()].sort((a, b) => b.total - a.total)[0] || null,
        },
        attackPlan: {
          total: attackShots.length,
          cones,
        },
      };
    })
    .filter(
      (p) =>
        p.starter ||
        p.attack.total > 0 ||
        p.reception.total > 0 ||
        p.serveShots.length > 0 ||
        p.attackShots.length > 0 ||
        Object.keys(p.expectation || {}).length > 0
    )
    .sort((a, b) => {
      if (a.starter !== b.starter) return a.starter ? -1 : 1;
      const volA = a.attackShots.length + a.serveShots.length + a.attack.total;
      const volB = b.attackShots.length + b.serveShots.length + b.attack.total;
      return volB - volA || a.number - b.number;
    });

  // Cibles prioritaires au service chez l'adversaire (leurs réceptionneurs les plus fragiles)
  const receptionTargets = [...awayStats]
    .filter((p) => p.reception.total >= 1)
    .sort(
      (a, b) =>
        (a.reception.positivePct ?? 100) - (b.reception.positivePct ?? 100) ||
        b.reception.errors - a.reception.errors
    );

  return {
    awayName: statsState?.match?.opp || awayTeam?.name || 'Adversaire',
    homeName: statsState?.match?.us || homeTeam?.name || 'Notre équipe',
    totalServeShots: oppShots.filter((s) => s.kind === 'serve').length,
    totalAttackShots: oppShots.filter((s) => s.kind === 'attack').length,
    players,
    receptionTargets,
    allOpponentShots: oppShots,
  };
}

