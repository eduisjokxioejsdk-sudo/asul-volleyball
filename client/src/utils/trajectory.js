// ============================================================================
// Fiches de trajectoire — notations DataVolley, géométrie (filet, zone de bloc,
// rebond en 3 points), filtres, HeatMap et conversions base ↔ écran.
//
// Convention : une flèche a un point de départ (`start`), un point intermédiaire
// optionnel au bloc (`via`) et un point d'arrivée (`end`) exprimés dans le
// repère du terrain complet (utils/courtGeometry : 1 unité = 10 cm).
//
// Notations DataVolley :
//   • Attaque (Frappée = flèche droite · Feinte = flèche en arc de cercle) :
//       # (vert)   — attaque gagnante ou bloc-out (3e point dehors ou terrain adverse)
//       + (bleu)   — attaque positive (rejouée difficilement / continuité +)
//       0 (orange) — attaque neutre / défendue (continuité)
//       / (rouge)  — contre gagnant adverse (après touche au bloc dans le terrain)
//       = (rouge)  — faute directe (attaque dehors ou dans le filet)
//   • Service :
//       # (vert)   — ace
//       + (bleu)   — service positif
//       ! (bleu)   — service moyen (pas de 1er tempo)
//       0 (bleu)   — service neutre
//       - (bleu)   — service négatif
//       = (rouge)  — faute de service (dehors ou dans le filet)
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
  zoneFromPoint,
} from './courtGeometry.js';

export const COLOR_GREEN = '#34a853';
export const COLOR_BLUE = '#4285f4';
export const COLOR_ORANGE = '#ff8f00';
export const COLOR_RED = '#ea4335';
export const BLOCK_PREVIEW_COLOR = '#f59e0b';
export const CORD_PREVIEW_COLOR = '#38bdf8';

/** Catalogue complet des notations DataVolley (union Attaque + Service). */
export const TRAJECTORY_RESULTS = [
  { id: '#', code: '#', label: '# — Point / Ace', short: '#', color: COLOR_GREEN, markerKey: 'hash', arc: false },
  { id: '+', code: '+', label: '+ — Positif', short: '+', color: COLOR_BLUE, markerKey: 'plus', arc: false },
  { id: '!', code: '!', label: '! — Moyen (!)', short: '!', color: COLOR_BLUE, markerKey: 'excl', arc: false },
  { id: '0', code: '0', label: '0 — Neutre (0)', short: '0', color: COLOR_ORANGE, serveColor: COLOR_BLUE, markerKey: 'zero-attack', serveMarkerKey: 'zero-serve', arc: false },
  { id: '-', code: '-', label: '- — Négatif (-)', short: '-', color: COLOR_BLUE, markerKey: 'minus', arc: false },
  { id: '/', code: '/', label: '/ — Contre gagnant', short: '/', color: COLOR_RED, markerKey: 'slash', arc: false },
  { id: '=', code: '=', label: '= — Faute (out / filet)', short: '=', color: COLOR_RED, markerKey: 'eq', arc: false, auto: true },
];

/** Marqueurs SVG sûrs (sans caractères spéciaux dans les attributs `id` / `url(#...)`). */
export const TRAJECTORY_MARKERS = [
  { key: 'hash', color: COLOR_GREEN },
  { key: 'plus', color: COLOR_BLUE },
  { key: 'excl', color: COLOR_BLUE },
  { key: 'zero-attack', color: COLOR_ORANGE },
  { key: 'zero-serve', color: COLOR_BLUE },
  { key: 'minus', color: COLOR_BLUE },
  { key: 'slash', color: COLOR_RED },
  { key: 'eq', color: COLOR_RED },
  { key: 'block', color: BLOCK_PREVIEW_COLOR },
  { key: 'cord', color: CORD_PREVIEW_COLOR },
];

/** Modes d'affichage en consultation : Flèches ou HeatMap. */
export const DISPLAY_MODES = [
  { id: 'arrows', label: 'Flèches' },
  { id: 'heatmap', label: 'HeatMap' },
];

/** Issue attribuée automatiquement quand la flèche sort du terrain ou va dans le filet. */
export const FAULT_RESULT = '=';
export const OUT_RESULT = '=';
export const WIN_RESULT = '#';

/** Notations d'attaque (légende, filtres et rapports). */
export const ATTACK_RESULT_IDS = ['#', '+', '0', '/', '='];

/** Notations de service (légende, filtres et rapports). */
export const SERVE_RESULT_IDS = ['#', '+', '!', '0', '-', '='];

/** Choix proposés dans la popup quand une ATTAQUE tombe directement dans le terrain adverse (hors bloc). */
export const POPUP_RESULTS = ['#', '+', '0', '='];

/** Choix proposés dans la popup quand un SERVICE tombe dans le terrain adverse. */
export const SERVE_RESULTS = ['#', '+', '!', '0', '-', '='];

/** Choix proposés quand une ATTAQUE touche le bloc et que le 3e point retombe DANS le camp de l'attaquant. */
export const BLOCK_REBOUND_RESULTS = ['+', '0', '/'];

/** Choix proposés quand une ATTAQUE touche le bloc et que le 3e point retombe DANS le terrain adverse. */
export const BLOCK_REBOUND_OPPONENT_RESULTS = ['#', '+', '0', '/'];

/** Conversion des anciennes issues enregistrées en base vers les notations DataVolley. */
const LEGACY_RESULT_MAP = {
  point: '#',
  block_out: '#',
  feinte_point: '#',
  continuite: '+',
  contre_rejoue: '+',
  feinte_continuite: '+',
  contree: '/',
  faute: '=',
  out: '=',
};

/**
 * Normalise une issue (y compris issue héritée d'une ancienne fiche) selon le
 * type de frappe ('serve' ou 'attack').
 */
export function normalizeResultForKind(result, kind = 'attack') {
  const raw = String(result ?? '').trim();
  const mapped = LEGACY_RESULT_MAP[raw] || raw || FAULT_RESULT;
  if (kind === 'serve') {
    if (mapped === '/') return '+';
    if (SERVE_RESULT_IDS.includes(mapped)) return mapped;
    return FAULT_RESULT;
  }
  if (kind === 'attack') {
    if (mapped === '!' || mapped === '-') return '0';
    if (ATTACK_RESULT_IDS.includes(mapped)) return mapped;
    return FAULT_RESULT;
  }
  return TRAJECTORY_RESULTS.some((r) => r.id === mapped) ? mapped : FAULT_RESULT;
}

/** Choix proposés dans la popup directe selon le type de frappe. */
export function popupResultsFor(kind, afterBlock = false, inOpponentCourt = false) {
  if (afterBlock) {
    if (kind === 'serve') return SERVE_RESULTS;
    return inOpponentCourt ? BLOCK_REBOUND_OPPONENT_RESULTS : BLOCK_REBOUND_RESULTS;
  }
  if (kind === 'serve') return SERVE_RESULTS;
  if (kind === 'all') return TRAJECTORY_RESULTS.map((r) => r.id);
  return POPUP_RESULTS;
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

/** Types d'attaque : frappée (flèche droite) ou feinte (flèche en arc de cercle). */
export const ATTACK_TYPES = [
  { id: 'normal', label: 'Frappée' },
  { id: 'feinte', label: 'Feinte' },
];

export const DEFAULT_ATTACK_TYPE = 'normal';

export function normalizeAttackType(value, legacyResult = null) {
  if (value === 'feinte' || value === 'tip') return 'feinte';
  if (legacyResult === 'feinte_point' || legacyResult === 'feinte_continuite') return 'feinte';
  return DEFAULT_ATTACK_TYPE;
}

export function attackTypeLabel(value) {
  return normalizeAttackType(value) === 'feinte' ? 'Feinte' : 'Frappée';
}

export function isFeintShot(shot) {
  if (!shot) return false;
  if (shot.kind && shot.kind !== 'attack') return false;
  return normalizeAttackType(shot.attack_type, shot.result) === 'feinte';
}

const RESULT_BY_ID = new Map(TRAJECTORY_RESULTS.map((r) => [r.id, r]));
const FALLBACK_RESULT = {
  id: 'inconnu',
  code: '?',
  label: 'Notation inconnue',
  short: '—',
  color: '#8b8b8b',
  markerKey: 'eq',
  arc: false,
};

/**
 * Métadonnées d'une notation DataVolley, adaptées au type de frappe (`0` est
 * orange à l'attaque et bleu au service).
 */
export function resultMeta(id, kind = 'attack') {
  const norm = LEGACY_RESULT_MAP[id] || id;
  const base = RESULT_BY_ID.get(norm);
  if (!base) return FALLBACK_RESULT;
  if (norm === '0' && kind === 'serve') {
    return {
      ...base,
      color: COLOR_BLUE,
      markerKey: 'zero-serve',
      label: '0 — Service neutre',
    };
  }
  if (norm === '0' && kind === 'attack') {
    return {
      ...base,
      color: COLOR_ORANGE,
      markerKey: 'zero-attack',
      label: '0 — Attaque rejouée',
    };
  }
  if (norm === '#' && kind === 'serve') {
    return { ...base, label: '# — Ace' };
  }
  if (norm === '#' && kind === 'attack') {
    return { ...base, label: '# — Attaque gagnante' };
  }
  if (norm === '+' && kind === 'attack') {
    return { ...base, label: '+ — Attaque positive' };
  }
  if (norm === '+' && kind === 'serve') {
    return { ...base, label: '+ — Service positif' };
  }
  return base;
}

export function resultLabel(id, kind = 'attack') {
  return resultMeta(id, kind).label;
}

export function resultShort(id, kind = 'attack') {
  return resultMeta(id, kind).short;
}

export function resultColor(id, kind = 'attack') {
  return resultMeta(id, kind).color;
}

export function resultMarkerKey(id, kind = 'attack') {
  return resultMeta(id, kind).markerKey || 'eq';
}

export function resultIsArc(id, attackType = null) {
  if (attackType === 'feinte' || attackType === 'tip') return true;
  if (id === 'feinte_point' || id === 'feinte_continuite') return true;
  return !!resultMeta(id).arc;
}

/** Marge (en unités = 10 cm) autour du terrain horizontal (utilisé par DataVolley). */
export const TRAJECTORY_MARGIN = 22;

/** Repère de dessin horizontal (18 m × 9 m, filet vertical) : conservé pour la compatibilité des données. */
export const TRAJECTORY_VIEWBOX = {
  x: LEFT_X - TRAJECTORY_MARGIN,
  y: FREE - TRAJECTORY_MARGIN,
  w: (RIGHT_X - LEFT_X) + TRAJECTORY_MARGIN * 2,
  h: M * U + TRAJECTORY_MARGIN * 2,
};

export const TRAJECTORY_VIEWBOX_STR =
  `${TRAJECTORY_VIEWBOX.x} ${TRAJECTORY_VIEWBOX.y} ${TRAJECTORY_VIEWBOX.w} ${TRAJECTORY_VIEWBOX.h}`;

/** Repères du terrain horizontal en base (x = longueur 18 m, y = largeur 9 m). */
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

// ----------------------------------------------------------------------------
// Orientation VERTICALE du terrain en mode Trajectoires (9 m × 18 m)
//   • Petits côtés (lignes de fond 9 m) EN HAUT et EN BAS
//   • Filet horizontal au centre
//   • Camp de l'équipe suivie EN BAS (P1 arrière-droite en bas à droite, P4 avant-gauche sous le filet à gauche)
//   • Camp adverse EN HAUT (en miroir de l'autre côté du filet)
//   • Compatibilité totale : toutes les flèches en base restent stockées dans le
//     repère canonique (x ∈ [LEFT_X..RIGHT_X], y ∈ [FREE..FREE+90]) et sont
//     projetées à la volée via `toVerticalView` / `fromVerticalView` (rotation -90°).
// ----------------------------------------------------------------------------

export const VERTICAL_MARGIN_X = 16;
export const VERTICAL_MARGIN_Y = 22;

/** Repères du terrain vertical (largeur 9 m = 90 u, hauteur 18 m = 180 u, filet horizontal). */
export const TRAJECTORY_VERTICAL_COURT = {
  x: FREE,                  // 5
  y: LEFT_X,                // 5
  w: M * U,                 // 90 (largeur 9 m : gauche → droite)
  h: RIGHT_X - LEFT_X,      // 180 (longueur 18 m : haut → bas)
  left: FREE,               // 5
  right: FREE + M * U,      // 95
  top: LEFT_X,              // 5 (ligne de fond adverse en haut)
  netY: NET_X,              // 95 (filet horizontal au milieu)
  bottom: RIGHT_X,          // 185 (ligne de fond de l'équipe suivie en bas)
  attack: ATTACK,           // 30 (lignes des 3 m à netY ± 30)
};

/** ViewBox SVG vertical : 122 × 224 unités (ratio portrait naturel d'un terrain de volley). */
export const TRAJECTORY_VERTICAL_VIEWBOX = {
  x: TRAJECTORY_VERTICAL_COURT.x - VERTICAL_MARGIN_X,
  y: TRAJECTORY_VERTICAL_COURT.y - VERTICAL_MARGIN_Y,
  w: TRAJECTORY_VERTICAL_COURT.w + VERTICAL_MARGIN_X * 2,
  h: TRAJECTORY_VERTICAL_COURT.h + VERTICAL_MARGIN_Y * 2,
};

export const TRAJECTORY_VERTICAL_VIEWBOX_STR =
  `${TRAJECTORY_VERTICAL_VIEWBOX.x} ${TRAJECTORY_VERTICAL_VIEWBOX.y} ${TRAJECTORY_VERTICAL_VIEWBOX.w} ${TRAJECTORY_VERTICAL_VIEWBOX.h}`;

export const COURT_ZOOM_MIN = 1;
export const COURT_ZOOM_MAX = 4;

/**
 * Calcule un viewBox SVG vertical zoomé (`scale` dans [1..4]) et centré sur `center`,
 * borné pour rester dans les limites de `TRAJECTORY_VERTICAL_VIEWBOX`.
 */
export function computeZoomViewBox(scale = 1, center = null, base = TRAJECTORY_VERTICAL_VIEWBOX) {
  const s = Math.max(COURT_ZOOM_MIN, Math.min(COURT_ZOOM_MAX, Number(scale) || 1));
  if (s <= 1.001) {
    return { x: base.x, y: base.y, w: base.w, h: base.h };
  }
  const w = base.w / s;
  const h = base.h / s;
  const cx = center && Number.isFinite(center.x) ? center.x : base.x + base.w / 2;
  const cy = center && Number.isFinite(center.y) ? center.y : base.y + base.h / 2;
  const x = Math.max(base.x, Math.min(base.x + base.w - w, cx - w / 2));
  const y = Math.max(base.y, Math.min(base.y + base.h - h, cy - h / 2));
  return { x: r1(x), y: r1(y), w: r1(w), h: r1(h) };
}

/**
 * Zoom centré sur un point d'ancrage `anchor` (en coordonnées SVG verticales),
 * de sorte que le point sous le curseur reste fixe à l'écran.
 */
export function zoomViewBoxAt(currentVb, nextScale, anchor = null, base = TRAJECTORY_VERTICAL_VIEWBOX) {
  const s = Math.max(COURT_ZOOM_MIN, Math.min(COURT_ZOOM_MAX, Number(nextScale) || 1));
  if (s <= 1.001) {
    return { x: base.x, y: base.y, w: base.w, h: base.h };
  }
  const vb = currentVb || base;
  const nextW = base.w / s;
  const nextH = base.h / s;
  const ax = anchor && Number.isFinite(anchor.x) ? anchor.x : vb.x + vb.w / 2;
  const ay = anchor && Number.isFinite(anchor.y) ? anchor.y : vb.y + vb.h / 2;
  const rx = vb.w > 0 ? (ax - vb.x) / vb.w : 0.5;
  const ry = vb.h > 0 ? (ay - vb.y) / vb.h : 0.5;
  const clampedX = Math.max(base.x, Math.min(base.x + base.w - nextW, ax - rx * nextW));
  const clampedY = Math.max(base.y, Math.min(base.y + base.h - nextH, ay - ry * nextH));
  return { x: r1(clampedX), y: r1(clampedY), w: r1(nextW), h: r1(nextH) };
}

/** Déplace un viewBox zoomé de `(dx, dy)` unités SVG verticales, borné au terrain complet. */
export function panViewBox(currentVb, dx, dy, base = TRAJECTORY_VERTICAL_VIEWBOX) {
  const vb = currentVb || base;
  const clampedX = Math.max(base.x, Math.min(base.x + base.w - vb.w, vb.x + (Number(dx) || 0)));
  const clampedY = Math.max(base.y, Math.min(base.y + base.h - vb.h, vb.y + (Number(dy) || 0)));
  return { x: r1(clampedX), y: r1(clampedY), w: vb.w, h: vb.h };
}

const CANONICAL_SUM = LEFT_X + RIGHT_X; // 190
const CANONICAL_Y_SUM = FREE + (FREE + M * U); // 100

/**
 * Projette un point du repère canonique (gauche → droite) vers le terrain vertical :
 *   • `flipped = false` (défaut) : équipe suivie en BAS (vy > 95), P4 à gauche, P1/P2 à droite.
 *   • `flipped = true` (retourné 180°) : équipe suivie en HAUT (vy < 95), P4 à droite, P1/P2 à gauche.
 */
export function toVerticalView(point, flipped = false) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  if (flipped) {
    return {
      x: r1(CANONICAL_Y_SUM - point.y),
      y: r1(point.x),
    };
  }
  return {
    x: r1(point.y),
    y: r1(CANONICAL_SUM - point.x),
  };
}

/** Inverse exact de `toVerticalView` : point cliqué sur le SVG vertical → repère canonique de stockage. */
export function fromVerticalView(vPoint, flipped = false) {
  if (!vPoint || !Number.isFinite(vPoint.x) || !Number.isFinite(vPoint.y)) return null;
  if (flipped) {
    return {
      x: r1(vPoint.y),
      y: r1(CANONICAL_Y_SUM - vPoint.x),
    };
  }
  return {
    x: r1(CANONICAL_SUM - vPoint.y),
    y: r1(vPoint.x),
  };
}

/** Projette un rectangle (zone de bloc, cadre de sélection, cellule HeatMap) vers le SVG vertical. */
export function rectToVerticalView(rect, flipped = false) {
  if (!rect) return null;
  if (flipped) {
    return {
      x: r1(CANONICAL_Y_SUM - (rect.y + rect.h)),
      y: r1(rect.x),
      w: r1(rect.h),
      h: r1(rect.w),
    };
  }
  return {
    x: r1(rect.y),
    y: r1(CANONICAL_SUM - (rect.x + rect.w)),
    w: r1(rect.h),
    h: r1(rect.w),
  };
}

// ----------------------------------------------------------------------------
// Géométrie du filet et de la zone de bloc
// ----------------------------------------------------------------------------

/** Épaisseur de tolérance du filet côté adverse (1,5 unité = 15 cm). */
export const NET_FAULT_OVERHANG = 1.5;
/** Tolérance du filet au service (1,5 unité = 15 cm, alignée sur la zone de balle câblée). */
export const NET_SERVE_OVERHANG = NET_FAULT_OVERHANG;
/** Décalage de la zone de bloc / balle câblée derrière le filet (côté adverse). */
export const BLOCK_ZONE_OFFSET = NET_FAULT_OVERHANG;
/** Profondeur de la zone de bloc / balle câblée côté adverse (11,5 unités = 1,15 m). */
export const BLOCK_ZONE_DEPTH = 11.5;

const r1 = (v) => Math.round(v * 10) / 10;

/** Côté d'où part la frappe ('left' ou 'right') d'après le point de départ. */
export function attackOriginSide(start) {
  if (!start || !Number.isFinite(start.x)) return 'left';
  return start.x <= NET_X ? 'left' : 'right';
}

/**
 * Rectangle SVG de la zone de bloc (attaque) ou de balle câblée (service qui touche
 * la bande du filet avant de passer de l'autre côté) selon le côté de départ.
 * Pour un joueur en bas / à gauche (`fromSide === 'left'`), la zone est juste derrière
 * le filet dans le camp adverse (`NET_X + 1.5` à `NET_X + 13`).
 */
export function blockZoneRect(fromSide = 'left') {
  const x = fromSide === 'right'
    ? NET_X - BLOCK_ZONE_OFFSET - BLOCK_ZONE_DEPTH
    : NET_X + BLOCK_ZONE_OFFSET;
  return {
    x: r1(x),
    y: TRAJECTORY_COURT.top,
    w: BLOCK_ZONE_DEPTH,
    h: TRAJECTORY_COURT.h,
  };
}

/** Alias sémantique pour la zone de balle câblée au service (même géométrie que le bloc). */
export const netCordZoneRect = blockZoneRect;

/** Vrai si `point` tombe dans la zone de bloc (attaque) ou de balle câblée (service). */
export function isPointInBlockZone(point, start = null) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  const rect = blockZoneRect(attackOriginSide(start));
  return (
    point.x > rect.x &&
    point.x <= rect.x + rect.w &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.h
  );
}

export const isPointInNetCordZone = isPointInBlockZone;

/** Vrai si le curseur approche ou survole la zone de bloc / balle câblée (aperçu transparent). */
export function isPointNearBlockZone(point, start = null, margin = 5) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  const rect = blockZoneRect(attackOriginSide(start));
  return (
    point.x >= rect.x - margin &&
    point.x <= rect.x + rect.w + margin &&
    point.y >= rect.y - margin &&
    point.y <= rect.y + rect.h + margin
  );
}

export const isPointNearNetCordZone = isPointNearBlockZone;

/**
 * Vrai si le 2e point d'une frappe (dans les limites du terrain) échoue dans le
 * filet ou ne franchit pas le filet vers le camp adverse.
 */
export function isPointInNet(point, start = null, kind = 'attack') {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  if (!insideCourt(point)) return false;
  const fromLeft = attackOriginSide(start) === 'left';
  const overhang = kind === 'serve' ? NET_SERVE_OVERHANG : NET_FAULT_OVERHANG;
  return fromLeft ? point.x <= NET_X + overhang : point.x >= NET_X - overhang;
}

/** Vrai si le curseur survole la bande visuelle du filet (retour visuel rouge). */
export function isHoveringNetBand(point, start = null, kind = 'attack') {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  if (point.y < TRAJECTORY_COURT.top - 4 || point.y > TRAJECTORY_COURT.bottom + 4) return false;
  const overhang = kind === 'serve' ? NET_SERVE_OVERHANG : NET_FAULT_OVERHANG;
  const fromLeft = attackOriginSide(start) === 'left';
  return fromLeft
    ? point.x >= NET_X - 5 && point.x <= NET_X + overhang
    : point.x >= NET_X - overhang && point.x <= NET_X + 5;
}

/**
 * Décision au 2e clic d'une flèche (`start` → `end`) selon le type de frappe :
 *   • hors des lignes → `{ type: 'auto', result: '=', reason: 'out' }`
 *   • dans le filet / non franchi → `{ type: 'auto', result: '=', reason: 'net' }`
 *   • dans la zone transparente derrière le filet :
 *       - attaque → `{ type: 'block' }` (touche au bloc → 3e point)
 *       - service → `{ type: 'net_cord' }` (balle câblée qui touche le filet → 3e point puis notation)
 *   • dans le terrain adverse → `{ type: 'popup', choices }`
 */
export function landingOutcome(start, end, kind = 'attack') {
  if (!end) return null;
  if (!insideCourt(end)) {
    return { type: 'auto', result: FAULT_RESULT, reason: 'out' };
  }
  if (isPointInNet(end, start, kind)) {
    return { type: 'auto', result: FAULT_RESULT, reason: 'net' };
  }
  if (kind === 'attack' && isPointInBlockZone(end, start)) {
    return { type: 'block' };
  }
  if (kind === 'serve' && isPointInNetCordZone(end, start)) {
    return { type: 'net_cord' };
  }
  return { type: 'popup', choices: popupResultsFor(kind, false) };
}

/**
 * Décision au 3e clic après une touche au bloc (`start` → `via` → `end`) en ATTAQUE :
 *   • 3e point hors des lignes (OUT) → `{ type: 'auto', result: '#' }` (bloc-out gagnant, vert)
 *   • 3e point dans le terrain adverse → `{ type: 'popup', choices: ['#', '+', '0', '/'], inOpponentCourt: true }`
 *   • 3e point dans le camp de l'attaquant → `{ type: 'popup', choices: ['+', '0', '/'], inOpponentCourt: false }`
 */
export function blockReboundOutcome(end, start = null) {
  if (!end) return null;
  if (!insideCourt(end)) {
    return { type: 'auto', result: WIN_RESULT, reason: 'block_out' };
  }
  const fromLeft = attackOriginSide(start) === 'left';
  const inOpponentCourt = fromLeft ? end.x > NET_X : end.x < NET_X;
  return {
    type: 'popup',
    choices: inOpponentCourt ? BLOCK_REBOUND_OPPONENT_RESULTS : BLOCK_REBOUND_RESULTS,
    inOpponentCourt,
  };
}

/**
 * Décision au 3e clic après une balle câblée au SERVICE (`start` → `via` au filet → `end`) :
 *   • 3e point hors des lignes ou resté du mauvais côté du filet → `{ type: 'auto', result: '=' }` (faute, rouge)
 *   • 3e point retombé dans le terrain adverse → `{ type: 'popup', choices: SERVE_RESULTS }` (#, +, !, 0, -, =)
 */
export function netCordReboundOutcome(end, start = null) {
  if (!end) return null;
  if (!insideCourt(end)) {
    return { type: 'auto', result: FAULT_RESULT, reason: 'out' };
  }
  const fromLeft = attackOriginSide(start) === 'left';
  const crossedNet = fromLeft ? end.x > NET_X : end.x < NET_X;
  if (!crossedNet) {
    return { type: 'auto', result: FAULT_RESULT, reason: 'net' };
  }
  return { type: 'popup', choices: SERVE_RESULTS };
}

/**
 * Position dans le repère SVG (unités canoniques du terrain) d'un clic sur le terrain.
 * Supporte `orientation === 'vertical'` (nouveau terrain portrait : bas → haut)
 * et `orientation === 'horizontal'` (repère historique : gauche → droite).
 * Tient également compte du `preserveAspectRatio="xMidYMid meet"` si le conteneur
 * SVG a une boîte légèrement différente du ratio du viewBox.
 */
export function svgPointFromEvent(element, event, orientation = 'horizontal', flipped = false, customViewBox = null) {
  if (!element || !event) return null;
  const rect = typeof element.getBoundingClientRect === 'function' ? element.getBoundingClientRect() : null;
  if (!rect || !rect.width || !rect.height) return null;
  const isVert = orientation === 'vertical';
  const vb = customViewBox || (isVert ? TRAJECTORY_VERTICAL_VIEWBOX : TRAJECTORY_VIEWBOX);

  // Calcul exact tenant compte d'éventuelles marges preserveAspectRatio="xMidYMid meet"
  const scale = Math.min(rect.width / vb.w, rect.height / vb.h);
  const renderedW = vb.w * scale;
  const renderedH = vb.h * scale;
  const offsetX = rect.left + (rect.width - renderedW) / 2;
  const offsetY = rect.top + (rect.height - renderedH) / 2;

  const vx = vb.x + ((event.clientX - offsetX) / (renderedW || 1)) * vb.w;
  const vy = vb.y + ((event.clientY - offsetY) / (renderedH || 1)) * vb.h;

  if (isVert) {
    return fromVerticalView({ x: vx, y: vy }, flipped);
  }
  return { x: r1(vx), y: r1(vy) };
}

/** Issue automatique simple d'un point d'arrivée ('=' hors des lignes, sinon null). */
export function landingResult(end, start = null, kind = 'attack') {
  if (!end) return null;
  if (!insideCourt(end)) return FAULT_RESULT;
  if (start && isPointInNet(end, start, kind)) return FAULT_RESULT;
  return null;
}

/** Flèche droite. */
export function straightPath(from, to) {
  return {
    d: `M ${r1(from.x)} ${r1(from.y)} L ${r1(to.x)} ${r1(to.y)}`,
    control: null,
    arc: false,
  };
}

export const ARC_BULGE = 32;
export const COURT_MID_Y = FREE + (M * U) / 2;

export function arcPath(from, to, bulge = ARC_BULGE) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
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

/** Tracé d'une flèche : ligne brisée en 3 points si elle passe par le bloc (`via`), arc si feinte, droite sinon. */
export function shotPath(from, to, resultId, via = null, isFeint = false) {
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
  return (isFeint || resultIsArc(resultId)) ? arcPath(from, to) : straightPath(from, to);
}

/**
 * Projette un tracé canonique (`shotPath`) dans le repère vertical.
 * Le point de contrôle de l'arc (feinte) est calculé dans le repère canonique
 * avant projection, ce qui garantit une correspondance exacte avec `shotHitsRect`
 * et une courbure régulière en orientation normale ou retournée.
 */
export function verticalShotPath(from, to, resultId, via = null, flipped = false, isFeint = false) {
  const vFrom = toVerticalView(from, flipped);
  const vTo = toVerticalView(to, flipped);
  if (!vFrom || !vTo) return { d: '', control: null, arc: false };
  const canonical = shotPath(from, to, resultId, via, isFeint);
  if (canonical.via) {
    const vVia = toVerticalView(canonical.via, flipped);
    if (!vVia) return { d: '', control: null, arc: false };
    return {
      d: `M ${r1(vFrom.x)} ${r1(vFrom.y)} L ${r1(vVia.x)} ${r1(vVia.y)} L ${r1(vTo.x)} ${r1(vTo.y)}`,
      control: null,
      arc: false,
      via: vVia,
    };
  }
  if (canonical.arc && canonical.control) {
    const vCtrl = toVerticalView(canonical.control, flipped);
    if (!vCtrl) return { d: '', control: null, arc: false };
    return {
      d: `M ${r1(vFrom.x)} ${r1(vFrom.y)} Q ${r1(vCtrl.x)} ${r1(vCtrl.y)} ${r1(vTo.x)} ${r1(vTo.y)}`,
      control: vCtrl,
      arc: true,
    };
  }
  return {
    d: `M ${r1(vFrom.x)} ${r1(vFrom.y)} L ${r1(vTo.x)} ${r1(vTo.y)}`,
    control: null,
    arc: false,
  };
}

/** Violet « flashy » des flèches désignées par une zone, en consultation. */
export const SELECTION_COLOR = '#c026ff';

export function normalizeRect(a, b) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
  };
}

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
    if (p === 0) return q >= 0;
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

export function shotHitsRect(shot, rect) {
  if (!shot || !shot.start || !shot.end || !rect) return false;
  const path = shotPath(shot.start, shot.end, shot.result, shot.via, isFeintShot(shot));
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
 * Notations proposées pour un type de frappe : sert à la légende, aux filtres
 * par notation et à la consultation.
 */
export function resultsForKind(kind) {
  if (kind === 'serve') return SERVE_RESULT_IDS.map((id) => resultMeta(id, 'serve'));
  if (kind === 'attack') return ATTACK_RESULT_IDS.map((id) => resultMeta(id, 'attack'));
  return TRAJECTORY_RESULTS.map((r) => resultMeta(r.id, 'all'));
}

/** Vrai si la notation existe pour ce type de frappe. */
export function isResultForKind(result, kind) {
  const norm = LEGACY_RESULT_MAP[result] || result;
  if (kind === 'serve') return SERVE_RESULT_IDS.includes(norm);
  if (kind === 'attack') return ATTACK_RESULT_IDS.includes(norm);
  return TRAJECTORY_RESULTS.some((r) => r.id === norm);
}

/** Flèches à afficher en consultation, selon les notations masquées par le filtre. */
export function filterShots(shots, hidden) {
  const masked = new Set(hidden || []);
  const list = shots || [];
  if (masked.size === 0) return list;
  return list.filter((shot) => !masked.has(LEGACY_RESULT_MAP[shot.result] || shot.result));
}

export function shotsOfMatches(rows, matchIds) {
  const wanted = new Set([...(matchIds || [])].map(Number));
  const list = rows || [];
  if (wanted.size === 0) return [];
  return list.filter((row) => wanted.has(Number(row.match_id)));
}

export function selectedShots(shots, selectedIndexes) {
  const wanted = new Set([...(selectedIndexes || [])].map(Number));
  const list = shots || [];
  if (wanted.size === 0) return list;
  return list.filter((_, index) => wanted.has(index));
}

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

export function removeSelectedShots(allShots, targets) {
  const list = allShots || [];
  const targetSet = new Set(targets || []);
  if (targetSet.size === 0) return list;
  return list.filter((shot) => !targetSet.has(shot));
}

export function updateSelectedShotsServeType(allShots, targets, serveType) {
  const list = allShots || [];
  const targetSet = new Set(targets || []);
  if (targetSet.size === 0) return list;
  const normalized = normalizeServeType(serveType);
  return list.map((shot) =>
    targetSet.has(shot) && shot.kind === 'serve'
      ? { ...shot, serve_type: normalized }
      : shot
  );
}

export function updateSelectedShotsAttackType(allShots, targets, attackType) {
  const list = allShots || [];
  const targetSet = new Set(targets || []);
  if (targetSet.size === 0) return list;
  const normalized = normalizeAttackType(attackType);
  return list.map((shot) =>
    targetSet.has(shot) && shot.kind === 'attack' && !shot.via
      ? { ...shot, attack_type: normalized }
      : shot
  );
}

export const ATTACK_START_ZONES = [
  { id: '4', label: '4 — avant gauche', short: '4', lines: ['4'] },
  { id: 'decalee', label: 'Décalée', short: 'Déc.', lines: ['DÉC.'] },
  { id: 'fixe_avant', label: 'Fixe avant', short: 'Fixe av.', lines: ['FIXE', 'AV.'] },
  { id: 'fixe_arriere', label: 'Fixe arrière', short: 'Fixe ar.', lines: ['FIXE', 'AR.'] },
  { id: '2', label: '2 — avant droit', short: '2', lines: ['2'] },
  { id: '6', label: '6 — arrière centre', short: '6', lines: ['6'] },
  { id: '1', label: '1 — arrière droit', short: '1', lines: ['1'] },
];

const FRONT_ZONE_SLOTS = [
  { id: '4', y0: 5, y1: 23 },
  { id: 'decalee', y0: 23, y1: 41 },
  { id: 'fixe_avant', y0: 41, y1: 59 },
  { id: 'fixe_arriere', y0: 59, y1: 77 },
  { id: '2', y0: 77, y1: 95 },
];

const BACK_ZONE_SLOTS = [
  { id: '6', y0: 35, y1: 65 },
  { id: '1', y0: 65, y1: 95 },
];

const ATTACK_START_ZONE_BY_ID = new Map(ATTACK_START_ZONES.map((z) => [z.id, z]));

/**
 * Rectangles et points d'aimantation (snap) des 7 zones de départ d'attaque
 * en coordonnées canoniques, côté attaquant (`fromSide = 'left'` par défaut).
 *   • Avant (ligne des 3 m → filet) : 4, Décalée, Fixe avant, Fixe arrière, 2
 *   • Arrière (derrière la ligne des 3 m) : 6, 1
 */
export function attackStartZoneRects(fromSide = 'left') {
  const mirror = fromSide === 'right';
  const makeZone = (id, x0, x1, y0, y1, snapX, labelX, row) => {
    const meta = ATTACK_START_ZONE_BY_ID.get(id);
    const midY = (y0 + y1) / 2;
    if (mirror) {
      const mx0 = r1(CANONICAL_SUM - x1);
      const my0 = r1(CANONICAL_Y_SUM - y1);
      return {
        ...meta,
        row,
        rect: { x: mx0, y: my0, w: r1(x1 - x0), h: r1(y1 - y0) },
        snap: { x: r1(CANONICAL_SUM - snapX), y: r1(CANONICAL_Y_SUM - midY) },
        labelPos: { x: r1(CANONICAL_SUM - labelX), y: r1(CANONICAL_Y_SUM - midY) },
      };
    }
    return {
      ...meta,
      row,
      rect: { x: r1(x0), y: r1(y0), w: r1(x1 - x0), h: r1(y1 - y0) },
      snap: { x: r1(snapX), y: r1(midY) },
      labelPos: { x: r1(labelX), y: r1(midY) },
    };
  };

  const frontX0 = NET_X - ATTACK; // 65 (ligne des 3 m)
  const frontX1 = NET_X;          // 95 (filet)
  const backX0 = 30;
  const backX1 = NET_X - ATTACK;  // 65

  const out = [];
  for (const s of FRONT_ZONE_SLOTS) {
    out.push(makeZone(s.id, frontX0, frontX1, s.y0, s.y1, 85, 75, 'front'));
  }
  for (const s of BACK_ZONE_SLOTS) {
    out.push(makeZone(s.id, backX0, backX1, s.y0, s.y1, 57, 46, 'back'));
  }
  return out;
}

/**
 * Zone de départ d'attaque contenant `point` (pour l'aimantation au 1er clic
 * et le survol des zones transparentes), ou `null` hors des 7 zones.
 */
export function attackStartZoneAt(point, fromSide = 'left') {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const zones = attackStartZoneRects(fromSide);
  const mirror = fromSide === 'right';
  for (let i = 0; i < zones.length; i += 1) {
    const z = zones[i];
    const rc = z.rect;
    const inX = z.row === 'back'
      ? (mirror ? point.x > rc.x && point.x <= rc.x + rc.w : point.x >= rc.x && point.x < rc.x + rc.w)
      : (point.x >= rc.x && point.x <= rc.x + rc.w);
    if (!inX) continue;
    const isLastEdge = z.id === '2' || z.id === '1';
    const inY = mirror
      ? (isLastEdge ? point.y >= rc.y && point.y <= rc.y + rc.h : point.y > rc.y && point.y <= rc.y + rc.h)
      : (isLastEdge ? point.y >= rc.y && point.y <= rc.y + rc.h : point.y >= rc.y && point.y < rc.y + rc.h);
    if (inY) return z;
  }
  return null;
}

/**
 * Poste de départ d'une attaque déduit directement de la moitié réelle du point
 * `start` (fonctionne aussi bien pour l'équipe 1 que l'équipe 2, en saisie
 * manuelle verticale ou depuis un import DataVolley).
 */
export function attackZone(start) {
  if (!start || !Number.isFinite(start.x) || !Number.isFinite(start.y)) return null;
  const fromRight = attackOriginSide(start) === 'right';
  const depth = fromRight ? (RIGHT_X - start.x) / U : (start.x - LEFT_X) / U;
  const width = fromRight ? M - (start.y - FREE) / U : (start.y - FREE) / U;
  if (depth >= M - ATTACK_M) {
    if (width < 1.8) return '4';
    if (width < 3.6) return 'decalee';
    if (width < 5.4) return 'fixe_avant';
    if (width < 7.2) return 'fixe_arriere';
    return '2';
  }
  if (width >= 6) return '1';
  if (width >= 3) return '6';
  return 'autre';
}

export function countByAttackZone(shots) {
  const out = {};
  for (const z of ATTACK_START_ZONES) out[z.id] = 0;
  for (const shot of shots || []) {
    if (shot?.kind !== 'attack') continue;
    const z = attackZone(shot.start);
    if (z && out[z] != null) out[z] += 1;
  }
  return out;
}

export function filterShotsByZone(shots, zones) {
  const wanted = new Set(zones || []);
  const list = shots || [];
  if (wanted.size === 0) return list;
  return list.filter((shot) => shot.kind !== 'attack' || wanted.has(attackZone(shot.start)));
}

export function filterShotsByServeType(shots, serveType = 'all') {
  const list = shots || [];
  if (!serveType || serveType === 'all') return list;
  return list.filter((shot) => shot.kind !== 'serve' || normalizeServeType(shot.serve_type) === serveType);
}

export function filterShotsByAttackType(shots, attackType = 'all') {
  const list = shots || [];
  if (!attackType || attackType === 'all') return list;
  return list.filter(
    (shot) => shot.kind !== 'attack' || normalizeAttackType(shot.attack_type, shot.result) === attackType
  );
}

/** Compteurs à zéro, une entrée par notation DataVolley. */
export function emptyCounts() {
  const out = {};
  for (const r of TRAJECTORY_RESULTS) out[r.id] = 0;
  return out;
}

/** Répartition des flèches d'une liste par notation DataVolley. */
export function countByResult(shots) {
  const out = emptyCounts();
  for (const shot of shots || []) {
    const norm = LEGACY_RESULT_MAP[shot?.result] || shot?.result;
    if (out[norm] != null) out[norm] += 1;
  }
  return out;
}

export function sumCounts(counts) {
  return Object.values(counts || {}).reduce((total, value) => total + (Number(value) || 0), 0);
}

export function shotsOfKind(shots, kind) {
  const list = shots || [];
  return kind === 'all' ? list : list.filter((s) => s.kind === kind);
}

/**
 * Formate un taux d'efficacité en pourcentage avec 1 décimale (ex. `0.375` → `37,5 %`).
 */
export function formatEffPct(rate) {
  if (rate == null || !Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(1).replace('.', ',')} %`;
}

/**
 * Rapport d'un ensemble de flèches : total par type de frappe, détail par
 * notation DataVolley, points (#), continuités (+, !, 0, -), contres (/), fautes (=)
 * et efficacité nette (Service : ((# + +) − =) / TOTAL ; Attaque : (# − =) / TOTAL).
 */
export function shotsReport(shots) {
  const list = shots || [];
  const serve = countByResult(list.filter((s) => s.kind === 'serve'));
  const attack = countByResult(list.filter((s) => s.kind === 'attack'));
  const counts = countByResult(list);
  const total = list.length;
  const points = counts['#'] || 0;
  const continuity = (counts['+'] || 0) + (counts['!'] || 0) + (counts['0'] || 0) + (counts['-'] || 0);
  const contree = counts['/'] || 0;
  const errors = counts['='] || 0;
  const serveEffNum = ((serve['#'] || 0) + (serve['+'] || 0)) - (serve['='] || 0);
  const attackEffNum = (attack['#'] || 0) - (attack['='] || 0);
  const efficiency = total ? (serveEffNum + attackEffNum) / total : 0;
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
    contree,
    successRate: total ? points / total : 0,
    efficiency,
    errorRate: total ? (errors + contree) / total : 0,
  };
}

export function playerReport(shots, playerNumber) {
  const list = (shots || []).filter((s) => Number(s.player_number) === Number(playerNumber));
  return { player_number: Number(playerNumber), ...shotsReport(list) };
}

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

export function shotsFor(shots, teamSide, kind, playerNumber) {
  return (shots || []).filter(
    (s) =>
      s.team_side === teamSide &&
      s.kind === kind &&
      Number(s.player_number) === Number(playerNumber)
  );
}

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

/** Ligne de base `trajectory_shots` → flèche utilisée par l'écran (normalisée DataVolley). */
export function shotFromRow(row) {
  const kind = row?.kind === 'attack' ? 'attack' : 'serve';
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
    result: normalizeResultForKind(row?.result, kind),
    serve_type: kind === 'serve' ? normalizeServeType(row?.serve_type) : null,
    attack_type: kind === 'attack' ? normalizeAttackType(row?.attack_type, row?.result) : null,
    set_number: row?.set_number ?? null,
    timecode: row?.timecode != null && Number.isFinite(Number(row.timecode)) ? Number(row.timecode) : null,
  };
}

/** Flèche de l'écran → corps envoyé au serveur. */
export function shotToRow(shot) {
  const kind = shot.kind === 'attack' ? 'attack' : 'serve';
  return {
    team_side: shot.team_side,
    player_number: Number(shot.player_number),
    kind,
    start: { x: r1(shot.start.x), y: r1(shot.start.y) },
    via: shot.via ? { x: r1(shot.via.x), y: r1(shot.via.y) } : null,
    end: { x: r1(shot.end.x), y: r1(shot.end.y) },
    result: normalizeResultForKind(shot.result, kind),
    serve_type: kind === 'serve' ? normalizeServeType(shot.serve_type) : null,
    attack_type: kind === 'attack' ? normalizeAttackType(shot.attack_type, shot.result) : null,
    set_number: shot.set_number ?? null,
    timecode: shot.timecode != null && Number.isFinite(Number(shot.timecode)) ? Number(shot.timecode) : null,
  };
}

// ----------------------------------------------------------------------------
// Calcul de la HeatMap thermique d'impact (zones + densité gaussienne 2D)
// ----------------------------------------------------------------------------

const HEAT_STOPS = [
  { t: 0.0, r: 14, g: 165, b: 233 },   // bleu ciel (#0ea5e9)
  { t: 0.28, r: 6, g: 182, b: 212 },   // cyan (#06b6d4)
  { t: 0.5, r: 34, g: 197, b: 94 },    // vert (#22c55e)
  { t: 0.72, r: 250, g: 204, b: 21 },  // jaune (#facc15)
  { t: 0.88, r: 249, g: 115, b: 22 },  // orange (#f97316)
  { t: 1.0, r: 239, g: 68, b: 68 },    // rouge (#ef4444)
];

/** Couleur thermique RGB interpolée pour une intensité normalisée `t` dans [0, 1]. */
export function heatThermalColor(t) {
  const clamped = Math.max(0, Math.min(1, Number(t) || 0));
  for (let i = 0; i < HEAT_STOPS.length - 1; i += 1) {
    const a = HEAT_STOPS[i];
    const b = HEAT_STOPS[i + 1];
    if (clamped <= b.t || i === HEAT_STOPS.length - 2) {
      const span = (b.t - a.t) || 1;
      const u = Math.max(0, Math.min(1, (clamped - a.t) / span));
      const r = Math.round(a.r + (b.r - a.r) * u);
      const g = Math.round(a.g + (b.g - a.g) * u);
      const bl = Math.round(a.b + (b.b - a.b) * u);
      return `rgb(${r}, ${g}, ${bl})`;
    }
  }
  return 'rgb(239, 68, 68)';
}

/**
 * Génère la grille de densité thermique 2D (noyau gaussien sur les points
 * d'impact `shot.end`) ainsi que la répartition par zone (1-9 de chaque camp).
 */
export function computeHeatmap(shots, options = {}) {
  const list = (shots || []).filter(
    (s) => s && s.end && Number.isFinite(s.end.x) && Number.isFinite(s.end.y)
  );
  const step = options.step || 4;
  const sigma = options.sigma || 11;
  const twoSigmaSq = 2 * sigma * sigma;
  const cutoff = sigma * 2.8;
  const cutoffSq = cutoff * cutoff;

  const zoneCounts = { left: {}, right: {}, out: 0 };
  for (const s of list) {
    if (!insideCourt(s.end)) {
      zoneCounts.out += 1;
    } else if (s.end.x < NET_X) {
      const z = zoneFromPoint(s.end, 'home');
      if (z) zoneCounts.left[z] = (zoneCounts.left[z] || 0) + 1;
    } else {
      const z = zoneFromPoint(s.end, 'away');
      if (z) zoneCounts.right[z] = (zoneCounts.right[z] || 0) + 1;
    }
  }

  if (list.length === 0) {
    return { total: 0, cells: [], points: [], zoneCounts, maxDensity: 0 };
  }

  const vb = TRAJECTORY_VIEWBOX;
  const rawCells = [];
  let maxDensity = 0;

  for (let y = vb.y; y < vb.y + vb.h; y += step) {
    const cy = y + step / 2;
    for (let x = vb.x; x < vb.x + vb.w; x += step) {
      const cx = x + step / 2;
      let sum = 0;
      for (let i = 0; i < list.length; i += 1) {
        const dx = cx - list[i].end.x;
        const dy = cy - list[i].end.y;
        const dSq = dx * dx + dy * dy;
        if (dSq <= cutoffSq) {
          sum += Math.exp(-dSq / twoSigmaSq);
        }
      }
      if (sum > 0.02) {
        rawCells.push({ x: r1(x), y: r1(y), val: sum });
        if (sum > maxDensity) maxDensity = sum;
      }
    }
  }

  const denom = maxDensity || 1;
  const cells = [];
  for (let i = 0; i < rawCells.length; i += 1) {
    const c = rawCells[i];
    const t = c.val / denom;
    if (t < 0.08) continue;
    cells.push({
      x: c.x,
      y: c.y,
      w: r1(step + 0.5),
      h: r1(step + 0.5),
      intensity: Math.round(t * 1000) / 1000,
      color: heatThermalColor(t),
      opacity: Math.round(Math.min(0.86, 0.16 + 0.7 * Math.pow(t, 0.85)) * 100) / 100,
    });
  }

  const points = list.map((s) => ({
    x: r1(s.end.x),
    y: r1(s.end.y),
    result: s.result,
    kind: s.kind,
  }));

  return {
    total: list.length,
    cells,
    points,
    zoneCounts,
    maxDensity: Math.round(maxDensity * 100) / 100,
  };
}
