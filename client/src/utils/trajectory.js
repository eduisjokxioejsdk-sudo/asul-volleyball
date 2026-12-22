// ============================================================================
// Fiches de trajectoire — catalogue des issues, géométrie des flèches et
// conversions entre la base et l'écran.
//
// Convention : une flèche a un point de départ et un point d'arrivée exprimés
// dans le repère du terrain complet (utils/courtGeometry : 1 unité = 10 cm).
// L'issue est décidée par l'arrivée :
//   • arrivée hors des lignes → 'out' (rouge, aucun choix à saisir) ;
//   • arrivée dans le terrain → popup : point / feinte point / continuité /
//     feinte continuité / faute.
//
// Code couleur : point = vert, continuité = bleu, contrée = orange, faute et
// dehors = rouge. Les feintes gardent le vert ou le bleu de leur famille, mais
// leur flèche est dessinée en arc de cercle pour les distinguer d'un œil.
// ============================================================================

import {
  ATTACK,
  ATTACK_M,
  FREE,
  LEFT_X,
  M,
  NET_X,
  RIGHT_X,
  U,
  insideCourt,
} from './courtGeometry.js';

/** Issues possibles d'une frappe. `arc` = flèche en arc (feinte). */
export const TRAJECTORY_RESULTS = [
  { id: 'point', label: 'Point', short: 'Point', color: '#34a853', arc: false },
  { id: 'block_out', label: 'Bloc-out', short: 'Bloc-out', color: '#34a853', arc: false },
  { id: 'feinte_point', label: 'Feinte point', short: 'Feinte pt', color: '#34a853', arc: true },
  { id: 'continuite', label: 'Continuité', short: 'Continuité', color: '#4285f4', arc: false },
  { id: 'contre_rejoue', label: 'Contre rejoué', short: 'Contre rej.', color: '#4285f4', arc: false },
  { id: 'feinte_continuite', label: 'Feinte continuité', short: 'Feinte cont', color: '#4285f4', arc: true },
  { id: 'faute', label: 'Faute', short: 'Faute', color: '#ea4335', arc: false },
  // Balle contrée (attaque bloquée par le contre adverse) : orange, bien
  // distinct du vert, du bleu et du rouge.
  { id: 'contree', label: 'Contrée', short: 'Contrée', color: '#ff8f00', arc: false },
  { id: 'out', label: 'Dehors', short: 'Dehors', color: '#ea4335', arc: false, auto: true },
];

/** Issue attribuée automatiquement quand la flèche sort du terrain. */
export const OUT_RESULT = 'out';

/** Choix proposés dans la popup pour une ATTAQUE (les feintes, le bloc-out et le contre rejoué y ont leur place). */
export const POPUP_RESULTS = ['point', 'block_out', 'feinte_point', 'feinte_continuite', 'continuite', 'contre_rejoue', 'faute', 'contree'];

/** Choix proposés dans la popup pour un SERVICE : pas de feinte au service. */
export const SERVE_RESULTS = ['point', 'continuite', 'faute'];

/**
 * Issues proposées selon le type de frappe : les feintes n'existent qu'à
 * l'attaque (un service se termine par un point, une continuité ou une faute).
 * Le rapport global ('all', qui réunit services et attaques) propose les mêmes
 * issues que l'attaque : elles contiennent déjà celles du service.
 */
export function popupResultsFor(kind) {
  if (kind === 'all') return POPUP_RESULTS;
  return kind === 'serve' ? SERVE_RESULTS : POPUP_RESULTS;
}

/**
 * Une issue qui n'a pas de sens pour le type de frappe est ramenée à l'issue
 * simple correspondante (données d'une ancienne saisie) : une feinte ou une
 * balle contrée n'existent qu'à l'attaque, on garde donc des fiches cohérentes.
 */
export function normalizeResultForKind(result, kind) {
  if (kind !== 'serve') return result;
  if (result === 'block_out') return 'point';
  if (result === 'contre_rejoue') return 'continuite';
  if (result === 'feinte_point') return 'point';
  if (result === 'feinte_continuite') return 'continuite';
  if (result === 'contree') return 'continuite';
  return result;
}

/** Types de frappe marqués dans la fiche. */
export const TRAJECTORY_KINDS = [
  { id: 'serve', label: 'Services' },
  { id: 'attack', label: 'Attaque' },
];

/** Types de service : smashé (trait plein) ou flottant (pointillés). */
export const SERVE_TYPES = [
  { id: 'smashed', label: 'Smashé' },
  { id: 'float', label: 'Flottant' },
];

export const DEFAULT_SERVE_TYPE = 'smashed';

export function normalizeServeType(value) {
  return value === 'float' ? 'float' : DEFAULT_SERVE_TYPE;
}

export function serveTypeLabel(value) {
  return normalizeServeType(value) === 'float' ? 'Flottant' : 'Smashé';
}

const RESULT_BY_ID = new Map(TRAJECTORY_RESULTS.map((r) => [r.id, r]));
const FALLBACK_RESULT = { id: 'inconnu', label: 'Issue inconnue', short: '—', color: '#8b8b8b', arc: false };

export function resultMeta(id) {
  return RESULT_BY_ID.get(id) || FALLBACK_RESULT;
}

export function resultLabel(id) {
  return resultMeta(id).label;
}

export function resultColor(id) {
  return resultMeta(id).color;
}

export function resultIsArc(id) {
  return !!resultMeta(id).arc;
}

/** Marge (en unités = 10 cm) autour du terrain pour viser hors des lignes. */
export const TRAJECTORY_MARGIN = 22;

/** Repère de dessin : terrain complet + zone libre, service compris. */
export const TRAJECTORY_VIEWBOX = {
  x: LEFT_X - TRAJECTORY_MARGIN,
  y: FREE - TRAJECTORY_MARGIN,
  w: (RIGHT_X - LEFT_X) + TRAJECTORY_MARGIN * 2,
  h: M * U + TRAJECTORY_MARGIN * 2,
};

export const TRAJECTORY_VIEWBOX_STR =
  `${TRAJECTORY_VIEWBOX.x} ${TRAJECTORY_VIEWBOX.y} ${TRAJECTORY_VIEWBOX.w} ${TRAJECTORY_VIEWBOX.h}`;

/** Repères du terrain complet, réexportés pour le rendu. */
export const TRAJECTORY_COURT = {
  x: LEFT_X,
  y: FREE,
  w: RIGHT_X - LEFT_X,
  h: M * U,
  netX: NET_X,
  attack: ATTACK,
  top: FREE,
  bottom: FREE + M * U,
};

const r1 = (v) => Math.round(v * 10) / 10;

/**
 * Position dans le repère SVG (unités du terrain) d'un clic sur le terrain.
 * Le SVG est rendu avec `width:100% ; height:auto`, donc son ratio suit celui
 * du viewBox : la conversion est une simple règle de trois.
 */
export function svgPointFromEvent(element, event) {
  if (!element || !event) return null;
  const rect = typeof element.getBoundingClientRect === 'function' ? element.getBoundingClientRect() : null;
  if (!rect || !rect.width || !rect.height) return null;
  const vb = TRAJECTORY_VIEWBOX;
  const x = vb.x + ((event.clientX - rect.left) / rect.width) * vb.w;
  const y = vb.y + ((event.clientY - rect.top) / rect.height) * vb.h;
  return { x: r1(x), y: r1(y) };
}

/** Issue automatique : 'out' dès que l'arrivée sort des lignes, sinon null. */
export function landingResult(end) {
  if (!end) return null;
  return insideCourt(end) ? null : OUT_RESULT;
}

/** Flèche droite (point, continuité, faute, dehors). */
export function straightPath(from, to) {
  return {
    d: `M ${r1(from.x)} ${r1(from.y)} L ${r1(to.x)} ${r1(to.y)}`,
    control: null,
    arc: false,
  };
}

/**
 * Bombe de l'arc des feintes, en unités (10 cm) : 32 unités = 3,2 m de
 * contrôle, soit environ 1,6 m d'écart maximum avec la corde. Un arc bien
 * marqué, impossible à confondre avec une flèche droite.
 */
export const ARC_BULGE = 32;

/** Ligne médiane du terrain (milieu de la largeur) : partage haut / bas. */
export const COURT_MID_Y = FREE + (M * U) / 2;

/**
 * Flèche en arc de cercle (feintes) : quadratique bombée perpendiculairement.
 * Sens du bombé :
 *   • vers le bas (comportement d'origine : l'arc contourne le filet par le
 *     bas) pour tout tracé qui n'est pas entièrement dans la moitié haute ;
 *   • vers le haut dès que la feinte DÉMARRE et FINIT dans la moitié haute du
 *     terrain : l'arc monte puis redescend sur son point d'arrivée.
 * Le sens ne dépend pas du sens du tracé (gauche → droite ou l'inverse).
 */
export function arcPath(from, to, bulge = ARC_BULGE) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  // Normale au trait : (-dy ; dx) ramenée à la longueur du trait. Sa composante
  // verticale indique de quel côté la formule d'origine bombait l'arc.
  const px = -dy / len;
  const py = dx / len;
  const versLeBasParDefaut = py > 0;
  const feinteDansLaMoitieHaute = from.y <= COURT_MID_Y && to.y <= COURT_MID_Y;
  const bombVersLeBas = feinteDansLaMoitieHaute ? !versLeBasParDefaut : versLeBasParDefaut;
  const dir = bombVersLeBas ? 1 : -1;
  const cx = midX + px * bulge * dir;
  const cy = midY + py * bulge * dir;
  return {
    d: `M ${r1(from.x)} ${r1(from.y)} Q ${r1(cx)} ${r1(cy)} ${r1(to.x)} ${r1(to.y)}`,
    control: { x: r1(cx), y: r1(cy) },
    arc: true,
  };
}

/** Tracé d'une flèche selon l'issue : ligne brisée en 3 points pour bloc-out, arc pour les feintes, droite sinon. */
export function shotPath(from, to, resultId, via = null) {
  if (via && Number.isFinite(via.x) && Number.isFinite(via.y)) {
    const vx = r1(via.x);
    const vy = r1(via.y);
    return {
      d: `M ${r1(from.x)} ${r1(from.y)} L ${vx} ${vy} L ${r1(to.x)} ${r1(to.y)}`,
      control: null,
      arc: false,
      via: { x: vx, y: vy },
    };
  }
  return resultIsArc(resultId) ? arcPath(from, to) : straightPath(from, to);
}

/**
 * Violet « flashy » des flèches désignées par une zone, en consultation :
 * impossible à confondre avec le code couleur des issues (vert, bleu, orange,
 * rouge).
 */
export const SELECTION_COLOR = '#c026ff';

/**
 * Rectangle normalisé (coin haut-gauche, largeur et hauteur positives) à partir
 * de deux coins : le glissement peut se faire dans n'importe quel sens.
 */
export function normalizeRect(a, b) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
  };
}

/**
 * Vrai si le segment [a;b] traverse le rectangle (rognage de Liang-Barsky : on
 * coupe le segment par les quatre bords, s'il reste un morceau il est dedans).
 */
function segmentHitsRect(a, b, rect) {
  const xmin = rect.x;
  const xmax = rect.x + rect.w;
  const ymin = rect.y;
  const ymax = rect.y + rect.h;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p, q) => {
    if (p === 0) return q >= 0; // segment parallèle à ce bord : dedans ou dehors
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return clip(-dx, a.x - xmin) && clip(dx, xmax - a.x) && clip(-dy, a.y - ymin) && clip(dy, ymax - a.y);
}

/** Points d'une quadratique (arc des feintes), échantillonnée en petits segments. */
function quadraticPoints(from, control, to, steps = 8) {
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    points.push({
      x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
      y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
    });
  }
  return points;
}

/**
 * Vrai si une flèche traverse la zone : une flèche droite est testée comme un
 * segment, une feinte comme la suite de petits segments de son arc.
 */
export function shotHitsRect(shot, rect) {
  if (!shot || !shot.start || !shot.end || !rect) return false;
  const path = shotPath(shot.start, shot.end, shot.result, shot.via);
  const points = path.arc && path.control
    ? quadraticPoints(shot.start, path.control, shot.end)
    : path.via
      ? [shot.start, path.via, shot.end]
      : [shot.start, shot.end];
  for (let i = 0; i < points.length - 1; i += 1) {
    if (segmentHitsRect(points[i], points[i + 1], rect)) return true;
  }
  return false;
}

/**
 * Index des flèches qui traversent la zone de sélection : elles sont affichées
 * en violet et leur nombre est annoncé à l'écran. Une zone vide (simple clic
 * sans glissement) ne désigne rien.
 *
 * @param {Array} shots flèches affichées (déjà filtrées par équipe et frappe)
 * @param {{x:number,y:number,w:number,h:number}|null} rect zone de sélection
 * @returns {number[]} index, dans l'ordre d'affichage, des flèches désignées
 */
export function selectedShotIndexes(shots, rect) {
  const list = shots || [];
  if (!rect || (rect.w <= 0 && rect.h <= 0)) return [];
  const indexes = [];
  list.forEach((shot, index) => {
    if (shotHitsRect(shot, rect)) indexes.push(index);
  });
  return indexes;
}

/**
 * Issues proposées pour un type de frappe, « dehors » compris : sert à la
 * légende, au menu de filtre et à la consultation (lecture seule).
 */
export function resultsForKind(kind) {
  return [...popupResultsFor(kind), OUT_RESULT].map(resultMeta);
}

/** Vrai si l'issue est proposée pour ce type de frappe. */
export function isResultForKind(result, kind) {
  return popupResultsFor(kind).includes(result) || result === OUT_RESULT;
}

/**
 * Flèches à afficher en consultation, selon les issues masquées par le filtre.
 * @param {Array} shots flèches de la fiche (déjà filtrées par équipe et frappe)
 * @param {Iterable<string>} hidden ids d'issues masquées (vide = tout afficher)
 */
export function filterShots(shots, hidden) {
  const masked = new Set(hidden || []);
  const list = shots || [];
  if (masked.size === 0) return list;
  return list.filter((shot) => !masked.has(shot.result));
}

/**
 * Lignes de flèches appartenant aux matchs sélectionnés pour un rapport cumulé.
 * Sert au rapport d'équipe : on peut réunir toutes les fiches ou seulement
 * quelques matchs choisis.
 * @param {Array} rows lignes venues du serveur (chacune porte `match_id`)
 * @param {Iterable<number|string>} matchIds ids des matchs inclus
 */
export function shotsOfMatches(rows, matchIds) {
  const wanted = new Set([...(matchIds || [])].map(Number));
  const list = rows || [];
  if (wanted.size === 0) return [];
  return list.filter((row) => wanted.has(Number(row.match_id)));
}

/**
 * Flèches retenues par une sélection sur le terrain (indices renvoyés par
 * `selectedShotIndexes`). Sans sélection, toutes les flèches restent comptées.
 * @param {Array} shots flèches affichées sur le terrain
 * @param {Iterable<number>} selectedIndexes indices des flèches désignées
 */
export function selectedShots(shots, selectedIndexes) {
  const wanted = new Set([...(selectedIndexes || [])].map(Number));
  const list = shots || [];
  if (wanted.size === 0) return list;
  return list.filter((_, index) => wanted.has(index));
}

/**
 * Réunit les flèches désignées (`targets`) sur un même point de départ
 * (`newStart`), tout en conservant leurs points d'arrivée (`end`), leur issue
 * (`result`) et toutes leurs autres propriétés. Les flèches non désignées
 * restent inchangées.
 *
 * @param {Array} allShots liste complète des flèches de la fiche
 * @param {Iterable<Object>} targets objets flèches sélectionnés à regrouper
 * @param {{x:number,y:number}} newStart nouveau point de départ commun
 * @returns {Array} nouvelle liste de flèches mise à jour
 */
export function regroupShotsToStart(allShots, targets, newStart) {
  const list = allShots || [];
  if (!newStart || !Number.isFinite(newStart.x) || !Number.isFinite(newStart.y)) {
    return list;
  }
  const targetSet = new Set(targets || []);
  if (targetSet.size === 0) return list;
  const start = { x: r1(newStart.x), y: r1(newStart.y) };
  return list.map((shot) => (targetSet.has(shot) ? { ...shot, start: { ...start } } : shot));
}

/**
 * Retire de la fiche toutes les flèches désignées (`targets`), sans modifier
 * les autres flèches (autres joueurs, autres frappes ou issues masquées).
 *
 * @param {Array} allShots liste complète des flèches de la fiche
 * @param {Iterable<Object>} targets objets flèches sélectionnés à supprimer
 * @returns {Array} nouvelle liste de flèches sans les cibles
 */
export function removeSelectedShots(allShots, targets) {
  const list = allShots || [];
  const targetSet = new Set(targets || []);
  if (targetSet.size === 0) return list;
  return list.filter((shot) => !targetSet.has(shot));
}

/**
 * Postes de départ d'une attaque : les trois zones de l'avant (4, 3, 2) et le
 * regroupement des zones arrière (5, 6, 1, 7, 8, 9). Sert au tri des attaques
 * selon l'endroit d'où part la flèche.
 */
export const ATTACK_START_ZONES = [
  { id: '4', label: '4 — avant gauche' },
  { id: '3', label: '3 — avant centre' },
  { id: '2', label: '2 — avant droit' },
  { id: 'arriere', label: 'Arrière (5, 6, 1, 7, 8, 9)' },
];

/**
 * Poste de départ d'une flèche d'attaque, dans le repère de l'équipe marquée :
 * le camp est partagé en 3 colonnes de 3 m (gauche → 4, centre → 3, droite → 2)
 * et la ligne d'attaque (3 m du filet) sépare l'avant de l'arrière.
 * `side` est le côté occupé par l'équipe marquée ('home' = moitié gauche du
 * terrain, 'away' = moitié droite), comme partout dans les fiches.
 * Renvoie '4', '3', '2' ou 'arriere' ; null si le point est illisible.
 */
export function attackZone(start, side = 'home') {
  if (!start || !Number.isFinite(start.x) || !Number.isFinite(start.y)) return null;
  // Coordonnées d'équipe : profondeur depuis la ligne de fond, largeur depuis
  // la ligne de gauche (voir courtGeometry.xyFrom).
  const depth = side === 'away' ? (RIGHT_X - start.x) / U : (start.x - LEFT_X) / U;
  const width = side === 'away' ? M - (start.y - FREE) / U : (start.y - FREE) / U;
  if (depth >= M - ATTACK_M) {
    if (width < M / 3) return '4';
    if (width < (M / 3) * 2) return '3';
    return '2';
  }
  return 'arriere';
}

/**
 * Flèches d'attaque dont le départ tombe dans les postes demandés. Les autres
 * flèches (services) ne sont pas concernées : elles restent affichées.
 * @param {Array} shots flèches (déjà filtrées par type de frappe)
 * @param {Iterable<string>} zones postes voulus (vide = toutes les attaques)
 * @param {'home'|'away'} side côté de l'équipe marquée
 */
export function filterShotsByZone(shots, zones, side = 'home') {
  const wanted = new Set(zones || []);
  const list = shots || [];
  if (wanted.size === 0) return list;
  return list.filter((shot) => shot.kind !== 'attack' || wanted.has(attackZone(shot.start, side)));
}

/**
 * Filtre les services selon leur type ('smashed' ou 'float'). Les attaques ne
 * sont pas concernées : elles restent affichées.
 */
export function filterShotsByServeType(shots, serveType = 'all') {
  const list = shots || [];
  if (!serveType || serveType === 'all') return list;
  return list.filter((shot) => shot.kind !== 'serve' || normalizeServeType(shot.serve_type) === serveType);
}

/** Compteurs à zéro, une entrée par issue. */
export function emptyCounts() {
  const out = {};
  for (const r of TRAJECTORY_RESULTS) out[r.id] = 0;
  return out;
}

/** Répartition des flèches d'une liste par issue. */
export function countByResult(shots) {
  const out = emptyCounts();
  for (const shot of shots || []) {
    if (out[shot.result] != null) out[shot.result] += 1;
  }
  return out;
}

/** Somme d'un dictionnaire de compteurs (nombre de flèches qu'il décrit). */
export function sumCounts(counts) {
  return Object.values(counts || {}).reduce((total, value) => total + (Number(value) || 0), 0);
}

/**
 * Flèches d'un type de frappe. Le rapport global utilise `'all'` : il réunit
 * alors services et attaques, sans distinction.
 */
export function shotsOfKind(shots, kind) {
  const list = shots || [];
  return kind === 'all' ? list : list.filter((s) => s.kind === kind);
}

/**
 * Rapport d'un ensemble de flèches (déjà réunies, tous matchs confondus) :
 * total par type de frappe, détail par issue, points, continuités et erreurs.
 * Une feinte réussie compte comme un point, une feinte de continuité comme une
 * continuité : le taux de réussite suit l'issue réellement obtenue.
 */
export function shotsReport(shots) {
  const list = shots || [];
  const serve = countByResult(list.filter((s) => s.kind === 'serve'));
  const attack = countByResult(list.filter((s) => s.kind === 'attack'));
  const counts = countByResult(list);
  const total = list.length;
  const points = counts.point + counts.feinte_point + (counts.block_out || 0);
  const continuity = counts.continuite + counts.feinte_continuite + (counts.contre_rejoue || 0);
  const errors = counts.faute + counts.out;
  return {
    total,
    serveTotal: sumCounts(serve),
    attackTotal: sumCounts(attack),
    counts,
    serve,
    attack,
    points,
    continuity,
    errors,
    contree: counts.contree,
    successRate: total ? points / total : 0,
    errorRate: total ? errors / total : 0,
  };
}

/** Rapport d'un joueur : ses flèches réunies (services + attaque). */
export function playerReport(shots, playerNumber) {
  const list = (shots || []).filter((s) => Number(s.player_number) === Number(playerNumber));
  return { player_number: Number(playerNumber), ...shotsReport(list) };
}

/**
 * Rapport global d'une équipe : un rapport par joueur, calculé à partir des
 * flèches de tous ses matchs. Les joueurs de l'effectif apparaissent même sans
 * flèche ; un numéro présent dans les flèches mais absent de l'effectif est
 * ajouté à la fin (joueur parti de l'équipe).
 */
export function teamReport(shots, roster) {
  const list = shots || [];
  const numbers = [];
  const push = (value) => {
    const number = Number(value);
    if (number > 0 && !numbers.includes(number)) numbers.push(number);
  };
  for (const player of roster || []) push(player.number);
  for (const shot of list) push(shot.player_number);

  const players = numbers.map((number) => {
    const meta = (roster || []).find((p) => Number(p.number) === number);
    return {
      player_number: number,
      name: meta?.name || '',
      role: meta?.role || 'universal',
      ...playerReport(list, number),
    };
  });

  return { players, ...shotsReport(list) };
}

/** Flèches d'un joueur pour un type de frappe et un côté donnés. */
export function shotsFor(shots, teamSide, kind, playerNumber) {
  return (shots || []).filter(
    (s) =>
      s.team_side === teamSide &&
      s.kind === kind &&
      Number(s.player_number) === Number(playerNumber)
  );
}

/** Effectif d'une équipe, trié par numéro (libéro compris). */
export function rosterOf(team) {
  return (team?.players || [])
    .map((p) => ({
      number: Number(p.number) || 0,
      name: p.name || '',
      role: p.role || 'universal',
    }))
    .filter((p) => p.number > 0)
    .sort((a, b) => a.number - b.number);
}

/** Ligne de base `trajectory_shots` → flèche utilisée par l'écran. */
export function shotFromRow(row) {
  const kind = row?.kind || 'serve';
  const via = row?.via_x != null && row?.via_y != null
    && Number.isFinite(Number(row.via_x)) && Number.isFinite(Number(row.via_y))
    ? { x: Number(row.via_x), y: Number(row.via_y) }
    : null;
  return {
    id: row?.id ?? null,
    team_side: row?.team_side || 'home',
    player_number: Number(row?.player_number) || 0,
    kind,
    start: { x: Number(row?.start_x) || 0, y: Number(row?.start_y) || 0 },
    via,
    end: { x: Number(row?.end_x) || 0, y: Number(row?.end_y) || 0 },
    result: row?.result || OUT_RESULT,
    serve_type: kind === 'serve' ? normalizeServeType(row?.serve_type) : null,
    set_number: row?.set_number ?? null,
    timecode: row?.timecode != null && Number.isFinite(Number(row.timecode)) ? Number(row.timecode) : null,
  };
}

/** Flèche de l'écran → corps envoyé au serveur. */
export function shotToRow(shot) {
  return {
    team_side: shot.team_side,
    player_number: Number(shot.player_number),
    kind: shot.kind,
    start: { x: r1(shot.start.x), y: r1(shot.start.y) },
    via: shot.via ? { x: r1(shot.via.x), y: r1(shot.via.y) } : null,
    end: { x: r1(shot.end.x), y: r1(shot.end.y) },
    result: shot.result,
    serve_type: shot.kind === 'serve' ? normalizeServeType(shot.serve_type) : null,
    set_number: shot.set_number ?? null,
    timecode: shot.timecode != null && Number.isFinite(Number(shot.timecode)) ? Number(shot.timecode) : null,
  };
}
