// ============================================================================
// Modèle de consultation unique du Direct.
// Convertit la saisie tactile Fast Direct vers les tableaux avancés, le banc
// et le comparatif, sans fabriquer les informations non saisies.
// ============================================================================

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
  const zone = String(action.z || '').replace(/^P/i, '').trim();
  const id = `${side === 'away' ? 'away' : 'home'}_${action.id || `${action.pid}_${action.set}_${action.ts}`}`;

  return {
    id,
    uid: id,
    action_index: Number(action.index) || 0,
    team: side === 'away' ? 'away' : 'home',
    player_number: Number(action.num) || 0,
    action: actionCode,
    evaluation: notation ? notation.slice(-1) : '',
    type: null,
    start_zone: zone || null,
    end_zone: null,
    start_subzone: null,
    end_subzone: null,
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

