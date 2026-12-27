// ============================================================================
// MOTEUR DE POSITIONS MONDIALES (5-1 INTERNATIONAL) — CLICK & SCOUT
//
// Calcule automatiquement :
//   1. Le 6 réellement sur le terrain avec remplacement automatique des DEUX
//      centraux par le libéro en ligne arrière (sauf le central en P1 au service).
//   2. Les positions tactiques exactes des 6 jetons sur le terrain horizontal
//      selon la rotation P1..P6 et la phase du point :
//        - 'serve'   : serveur derrière la ligne de fond (départ mémorisé),
//                      bloc regroupé au filet, défense en base ;
//        - 'receive' : formations mondiales de réception à 3 (R4_1 + R4_2 + Libéro)
//                      sans faute de position FIVB, pointu et passeur cachés ;
//        - 'base'    : postes de spécialité en cours d'échange (4, Centre, 2,
//                      Pipe en 6, Défense 5, Passeur / Pointu arrière en 1).
//   3. Le point de départ d'attaque fixe canonique de chaque attaquant
//      (4, Centre, 2, Pipe, Arrière 1).
// ============================================================================

import {
  FREE,
  LEFT_X,
  M,
  NET_X,
  RIGHT_X,
  U,
  insideCourt,
  subzoneFromPoint,
  toDv100Coords,
  xyFrom,
  zoneFromPoint,
} from '../../../utils/courtGeometry.js';
import {
  BACK_ROW,
  COURT_POSITIONS,
  FRONT_ROW,
  normalizeLineup,
  rotateLineup,
} from '../../../utils/rotation.js';
import { normalizePlayerRole } from './liveModel.js';

/** Ordre horaire des rotations du passeur lors des side-outs : P1 → P6 → P5 → P4 → P3 → P2. */
export const ROTATION_CYCLE = ['P1', 'P6', 'P5', 'P4', 'P3', 'P2'];

/** Marges élargies du SVG horizontal Click & Scout (zones de service + zones OUT confortables). */
export const CLICK_SCOUT_VIEWBOX = {
  x: -22,
  y: -12,
  w: 234,
  h: 124,
};

export const CLICK_SCOUT_VIEWBOX_STR = `${CLICK_SCOUT_VIEWBOX.x} ${CLICK_SCOUT_VIEWBOX.y} ${CLICK_SCOUT_VIEWBOX.w} ${CLICK_SCOUT_VIEWBOX.h}`;

/** Point de départ de service par défaut (en mètres dans le repère de l'équipe : derrière Zone 1). */
export const DEFAULT_SERVE_START_LOCAL = { depth: -1.35, width: 6.8 };

/**
 * Points de départ d'attaque fixes (en mètres dans le repère de l'équipe :
 * depth ∈ [0..9] de la ligne de fond vers le filet, width ∈ [0..9] de la gauche vers la droite).
 */
export const FIXED_ATTACK_ORIGINS_LOCAL = {
  '4': { depth: 8.3, width: 1.1, label: 'Aile 4', zone: '4' },
  '3': { depth: 8.4, width: 4.5, label: 'Centre', zone: '3' },
  '2': { depth: 8.3, width: 7.9, label: 'Aile 2', zone: '2' },
  pipe: { depth: 5.8, width: 4.5, label: 'Pipe', zone: '8' },
  back1: { depth: 5.8, width: 7.8, label: 'Arrière 2/1', zone: '9' },
  back5: { depth: 5.8, width: 1.3, label: 'Arrière 4/5', zone: '7' },
};

/** Positions géométriques de repli (zones P1..P6 standard). */
const FALLBACK_SPOTS_LOCAL = {
  P4: { depth: 7.4, width: 1.6 },
  P3: { depth: 7.6, width: 4.5 },
  P2: { depth: 7.4, width: 7.4 },
  P5: { depth: 2.4, width: 1.6 },
  P6: { depth: 2.2, width: 4.5 },
  P1: { depth: 2.4, width: 7.4 },
};

/**
 * Les 6 formations mondiales de réception en système 5-1 standard
 * (croisement Passeur↔Pointu, R4_1↔R4_2, Central_2↔Central_1, avec R4_1 en P2 quand Passeur est en P1).
 * Coordonnées [depth (0=fond..9=filet), width (0=gauche..9=droite)] garantissant 0 faute de position FIVB.
 */
const WORLD_51_RECEPTION_TEMPLATES = {
  P1: {
    // P1=Passeur, P2=R4_1(av), P3=Central_2(av), P4=Pointu(av), P5=R4_2(arr), P6=Libéro
    P4: { depth: 8.2, width: 0.8 },
    P3: { depth: 8.1, width: 4.3 },
    P2: { depth: 3.3, width: 7.2 },
    P5: { depth: 2.8, width: 1.8 },
    P6: { depth: 2.3, width: 4.6 },
    P1: { depth: 1.2, width: 8.2 },
  },
  P6: {
    // P6=Passeur, P1=R4_1(arr), P2=Central_2(av), P3=Pointu(av), P4=R4_2(av), P5=Libéro
    P4: { depth: 3.3, width: 1.7 },
    P3: { depth: 8.2, width: 5.8 },
    P2: { depth: 8.1, width: 7.9 },
    P5: { depth: 2.3, width: 4.3 },
    P6: { depth: 6.7, width: 5.2 },
    P1: { depth: 2.8, width: 7.3 },
  },
  P5: {
    // P5=Passeur, P6=R4_1(arr), P1=Libéro, P2=Pointu(av), P3=R4_2(av), P4=Central_1(av)
    P4: { depth: 8.1, width: 1.0 },
    P3: { depth: 3.3, width: 2.2 },
    P2: { depth: 8.2, width: 8.1 },
    P5: { depth: 5.4, width: 1.6 },
    P6: { depth: 2.3, width: 4.7 },
    P1: { depth: 2.8, width: 7.4 },
  },
  P4: {
    // P4=Passeur(av), P5=R4_1(arr), P6=Libéro, P1=Pointu(arr), P2=R4_2(av), P3=Central_1(av)
    P4: { depth: 8.2, width: 1.0 },
    P3: { depth: 8.1, width: 4.2 },
    P2: { depth: 3.3, width: 7.1 },
    P5: { depth: 2.8, width: 1.8 },
    P6: { depth: 2.3, width: 4.6 },
    P1: { depth: 1.1, width: 8.3 },
  },
  P3: {
    // P3=Passeur(av), P4=R4_1(av), P5=Libéro, P6=Pointu(arr), P1=R4_2(arr), P2=Central_1(av)
    P4: { depth: 3.3, width: 1.8 },
    P3: { depth: 8.2, width: 5.8 },
    P2: { depth: 8.1, width: 7.9 },
    P5: { depth: 2.3, width: 4.3 },
    P6: { depth: 1.0, width: 5.6 },
    P1: { depth: 2.8, width: 7.3 },
  },
  P2: {
    // P2=Passeur(av), P3=R4_1(av), P4=Central_2(av), P5=Pointu(arr), P6=R4_2(arr), P1=Libéro
    P4: { depth: 8.1, width: 1.1 },
    P3: { depth: 3.3, width: 2.2 },
    P2: { depth: 8.2, width: 6.6 },
    P5: { depth: 1.1, width: 0.9 },
    P6: { depth: 2.3, width: 4.7 },
    P1: { depth: 2.8, width: 7.4 },
  },
};

function round1(value) {
  return Math.round(Number(value) * 10) / 10;
}

function playerNum(player) {
  return Number(player?.num ?? player?.number ?? player?.player_number ?? 0) || 0;
}

function playerDisplayName(player) {
  const first = String(player?.first || '').trim();
  const last = String(player?.name || player?.last_name || '').trim();
  if (first || last) return `${first} ${last}`.trim();
  return String(player?.player_name || '').trim();
}

/** Normalise un code de rotation en 'P1'..'P6'. */
export function normalizeRotationCode(rot) {
  const clean = String(rot || 'P1').trim().toUpperCase();
  const num = clean.replace(/^P/, '');
  if (['1', '2', '3', '4', '5', '6'].includes(num)) return `P${num}`;
  return 'P1';
}

/** Côté SVG ('left' ou 'right') occupé par une équipe ('home' ou 'away'). */
export function courtSideForTeam(teamKey, courtFlipped = false) {
  const isAway = teamKey === 'away';
  if (!courtFlipped) return isAway ? 'right' : 'left';
  return isAway ? 'left' : 'right';
}

/** Convertit un point local (depth, width en mètres) en coordonnées SVG du terrain horizontal. */
export function localToSvg(local, side = 'left') {
  const p = xyFrom(Number(local?.depth) || 0, Number(local?.width) || 0, side);
  return { x: round1(p.x), y: round1(p.y) };
}

/** Inverse de `localToSvg` : coordonnées SVG → repère local { depth, width } de l'équipe sur `side`. */
export function svgToLocal(point, side = 'left') {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  if (side === 'left') {
    return {
      depth: Math.round(((point.x - LEFT_X) / U) * 100) / 100,
      width: Math.round(((point.y - FREE) / U) * 100) / 100,
    };
  }
  return {
    depth: Math.round(((RIGHT_X - point.x) / U) * 100) / 100,
    width: Math.round((M - (point.y - FREE) / U) * 100) / 100,
  };
}

/**
 * Projette une flèche tracée sur le terrain horizontal vers le repère canonique
 * des fiches Trajectoires (`TrajectoryCourt` attend toujours le tireur côté gauche x < 95).
 */
export function toCanonicalTrajectoryPoint(point, shooterCourtSide = 'left') {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  if (shooterCourtSide === 'left') {
    return { x: round1(point.x), y: round1(point.y) };
  }
  return {
    x: round1(LEFT_X + RIGHT_X - point.x),
    y: round1(FREE + (FREE + M * U) - point.y),
  };
}

/** Vrai si le point cliqué se situe dans la zone de service derrière la ligne de fond du côté `side`. */
export function isPointInServiceZone(point, side = 'left') {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  const withinExtendedWidth = point.y >= FREE - 4 && point.y <= FREE + M * U + 4;
  if (!withinExtendedWidth) return false;
  if (side === 'left') {
    return point.x < LEFT_X - 0.4 && point.x >= CLICK_SCOUT_VIEWBOX.x;
  }
  return point.x > RIGHT_X + 0.4 && point.x <= CLICK_SCOUT_VIEWBOX.x + CLICK_SCOUT_VIEWBOX.w;
}

/** Vrai si le point touche la bande du filet central. */
export function isPointOnNet(point, tolerance = 2.0) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  return (
    Math.abs(point.x - NET_X) <= tolerance &&
    point.y >= FREE - 4 &&
    point.y <= FREE + M * U + 4
  );
}

/** Vrai si le point tombe à l'intérieur de la moitié de terrain du côté `side` ('left' | 'right'). */
export function isPointInsideHalf(point, side = 'left') {
  if (!insideCourt(point)) return false;
  return side === 'left' ? point.x <= NET_X : point.x >= NET_X;
}

/**
 * Construit automatiquement un 6 de départ 5-1 mondial croisé pour la rotation `setterPos` ('P1'..'P6') :
 *   En P1 : P1=Passeur, P2=R4_1, P3=Central_2, P4=Pointu, P5=R4_2, P6=Central_1.
 */
export function buildStandard51Lineup({
  setter,
  opposite,
  outsides = [],
  middles = [],
  setterPos = 'P1',
} = {}) {
  const baseP1 = {
    P1: Number(setter) || null,
    P2: Number(outsides[0]) || null,
    P3: Number(middles[1] ?? middles[0]) || null,
    P4: Number(opposite) || null,
    P5: Number(outsides[1] ?? outsides[0]) || null,
    P6: Number(middles[0]) || null,
  };
  const target = normalizeRotationCode(setterPos);
  const steps = Math.max(0, ROTATION_CYCLE.indexOf(target));
  let cur = baseP1;
  for (let i = 0; i < steps; i += 1) {
    cur = rotateLineup(cur);
  }
  return cur;
}

/** Déduit un 6 de départ 5-1 à partir d'une liste de joueurs avec leurs rôles. */
export function inferStandard51FromRoster(players = [], setterPos = 'P1') {
  const normalized = (Array.isArray(players) ? players : [])
    .map((p) => ({
      num: playerNum(p),
      role: normalizePlayerRole(p?.role),
      starter: Boolean(p?.starter),
    }))
    .filter((p) => p.num > 0 && p.role !== 'libero');

  // Priorité aux joueurs marqués titulaires
  const sorted = [...normalized].sort((a, b) => (a.starter === b.starter ? 0 : a.starter ? -1 : 1));
  const used = new Set();
  const take = (role) => {
    const found = sorted.find((p) => !used.has(p.num) && p.role === role);
    if (found) {
      used.add(found.num);
      return found.num;
    }
    return null;
  };
  const takeAny = () => {
    const found = sorted.find((p) => !used.has(p.num));
    if (found) {
      used.add(found.num);
      return found.num;
    }
    return null;
  };

  const setter = take('setter') ?? takeAny();
  const opposite = take('opposite') ?? takeAny();
  const r4a = take('outside') ?? takeAny();
  const r4b = take('outside') ?? takeAny();
  const mba = take('middle') ?? takeAny();
  const mbb = take('middle') ?? takeAny();

  return buildStandard51Lineup({
    setter,
    opposite,
    outsides: [r4a, r4b],
    middles: [mba, mbb],
    setterPos,
  });
}

/** Retrouve la rotation actuelle ('P1'..'P6') en localisant le passeur dans le 6. */
export function detectSetterRotation(lineup, roster = [], fallback = 'P1') {
  const norm = normalizeLineup(lineup);
  const byNum = new Map();
  (Array.isArray(roster) ? roster : []).forEach((p) => {
    const n = playerNum(p);
    if (n) byNum.set(n, normalizePlayerRole(p?.role));
  });
  const setterSlot = COURT_POSITIONS.find((pos) => byNum.get(norm[pos]) === 'setter');
  return setterSlot || normalizeRotationCode(fallback);
}

/**
 * Résout les 6 joueurs effectivement présents sur le terrain, en appliquant le
 * remplacement automatique des DEUX centraux arrière par le Libéro.
 *
 * Règle officielle :
 * - En P6 et P5 : tout Central est remplacé automatiquement par le Libéro.
 * - En P1 : si l'équipe est en RÉCEPTION (`isServing = false`), le Central en P1
 *   est remplacé par le Libéro. Si l'équipe est AU SERVICE (`isServing = true`),
 *   le Central en P1 reste sur le terrain pour servir (et jouer la défense de ce point).
 */
export function resolveOnCourtWithLibero(
  lineup,
  roster = [],
  { liberoNumber = null, isServing = false, liberoEnabled = true } = {}
) {
  const norm = normalizeLineup(lineup);
  const byNum = new Map();
  (Array.isArray(roster) ? roster : []).forEach((p) => {
    const n = playerNum(p);
    if (!n) return;
    byNum.set(n, {
      number: n,
      name: playerDisplayName(p),
      first: String(p?.first || '').trim(),
      role: normalizePlayerRole(p?.role),
    });
  });

  const inferredLibero =
    Number(liberoNumber) ||
    [...byNum.values()].find((p) => p.role === 'libero')?.number ||
    null;

  const out = {};
  for (const pos of COURT_POSITIONS) {
    const num = norm[pos];
    const info = num ? byNum.get(num) : null;
    out[pos] = {
      position: pos,
      number: num || null,
      name: info?.name || '',
      first: info?.first || '',
      role: info?.role || 'universal',
      isLibero: Boolean(num && inferredLibero && num === inferredLibero),
      replacedNumber: null,
      row: BACK_ROW.includes(pos) ? 'back' : 'front',
    };
  }

  if (liberoEnabled && inferredLibero) {
    const alreadyOnCourt = COURT_POSITIONS.some((pos) => out[pos].number === inferredLibero);
    if (!alreadyOnCourt) {
      // Cherche le central arrière éligible au remplacement (priorité P6, P5, puis P1 hors service)
      const backCheckOrder = ['P6', 'P5', 'P1'];
      const targetSlot = backCheckOrder.find((pos) => {
        const slot = out[pos];
        if (!slot?.number || slot.role !== 'middle') return false;
        if (pos === 'P1' && isServing) return false;
        return true;
      });

      if (targetSlot) {
        const libInfo = byNum.get(inferredLibero) || {
          number: inferredLibero,
          name: 'Libéro',
          first: 'Lib',
          role: 'libero',
        };
        const replaced = out[targetSlot].number;
        out[targetSlot] = {
          position: targetSlot,
          number: inferredLibero,
          name: libInfo.name,
          first: libInfo.first,
          role: 'libero',
          isLibero: true,
          replacedNumber: replaced,
          row: 'back',
        };
      }
    }
  }

  return out;
}

/** Détermine le couloir d'attaque fixe ('4' | '3' | '2' | 'pipe' | 'back1') d'un joueur sur le terrain. */
export function resolvePlayerAttackSlot(slotInfo) {
  if (!slotInfo) return '4';
  const { position, role, row } = slotInfo;
  if (row === 'front') {
    if (role === 'outside') return '4';
    if (role === 'middle') return '3';
    if (role === 'opposite' || role === 'setter') return '2';
    if (position === 'P4') return '4';
    if (position === 'P3') return '3';
    return '2';
  }
  // Ligne arrière
  if (role === 'opposite') return 'back1';
  if (role === 'outside') return 'pipe';
  if (position === 'P1') return 'back1';
  if (position === 'P5') return 'back5';
  return 'pipe';
}

/** Vérifie si le 6 correspond à une structure 5-1 standard compatible avec le template de la rotation `rot`. */
function matchesStandard51Template(onCourt, rot) {
  const expectedSetter = onCourt[rot]?.role === 'setter';
  if (!expectedSetter) return false;
  const receiverRoles = new Set(['outside', 'libero']);
  const expectedReceiversByRot = {
    P1: ['P5', 'P6', 'P2'],
    P6: ['P4', 'P5', 'P1'],
    P5: ['P3', 'P6', 'P1'],
    P4: ['P5', 'P6', 'P2'],
    P3: ['P4', 'P5', 'P1'],
    P2: ['P3', 'P6', 'P1'],
  }[rot];
  if (!expectedReceiversByRot) return false;
  const matchedCount = expectedReceiversByRot.filter((pos) =>
    receiverRoles.has(onCourt[pos]?.role)
  ).length;
  return matchedCount >= 2;
}

/**
 * Calcule une formation de réception dynamique à 3 réceptionneurs sans faute de position
 * pour les compositions atypiques (ex. 4-2, rôles incomplets ou ordre personnalisé).
 */
function computeAdaptiveReceptionCoords(onCourt) {
  const coords = {};
  const isRec = (pos) => ['outside', 'libero'].includes(onCourt[pos]?.role);

  // Ligne arrière (P5 gauche, P6 centre, P1 droite)
  const backWidths = { P5: 1.8, P6: 4.6, P1: 7.4 };
  BACK_ROW.forEach((pos) => {
    const role = onCourt[pos]?.role;
    if (isRec(pos)) {
      coords[pos] = { depth: pos === 'P6' ? 2.3 : 2.8, width: backWidths[pos] };
    } else if (role === 'setter') {
      coords[pos] = {
        depth: pos === 'P1' ? 1.2 : 5.2,
        width: pos === 'P1' ? 8.2 : pos === 'P6' ? 5.1 : 1.5,
      };
    } else {
      coords[pos] = { depth: 1.1, width: pos === 'P5' ? 0.9 : pos === 'P6' ? 5.4 : 8.3 };
    }
  });

  // Ligne avant (P4 gauche, P3 centre, P2 droite) — respecte d(front) > d(back)
  const backPair = { P4: 'P5', P3: 'P6', P2: 'P1' };
  const frontWidths = { P4: 1.5, P3: 4.5, P2: 7.5 };
  FRONT_ROW.forEach((pos) => {
    const backD = coords[backPair[pos]]?.depth || 2.5;
    if (isRec(pos)) {
      coords[pos] = { depth: Math.max(3.3, backD + 0.6), width: frontWidths[pos] };
    } else {
      coords[pos] = { depth: Math.max(8.1, backD + 1.0), width: frontWidths[pos] };
    }
  });

  return coords;
}

/** Calcule les positions de Base (en cours d'échange) selon les postes de spécialité mondiaux. */
function computeSpecialtyBaseCoords(onCourt) {
  const coords = {};
  const takenKeys = new Set();

  const assign = (pos, depth, width) => {
    let w = width;
    let key = `${Math.round(depth)}_${Math.round(w)}`;
    while (takenKeys.has(key)) {
      w = w < 4.5 ? w + 1.5 : w - 1.5;
      key = `${Math.round(depth)}_${Math.round(w)}`;
    }
    takenKeys.add(key);
    coords[pos] = { depth, width: Math.max(0.8, Math.min(8.2, w)) };
  };

  // Ligne avant : R4 à gauche (4), Central au milieu (3), Pointu/Passeur à droite (2)
  FRONT_ROW.forEach((pos) => {
    const role = onCourt[pos]?.role;
    if (role === 'outside') assign(pos, 7.6, 1.3);
    else if (role === 'middle') assign(pos, 7.9, 4.5);
    else if (role === 'opposite') assign(pos, 7.6, 7.7);
    else if (role === 'setter') assign(pos, 8.2, 6.2);
    else assign(pos, FALLBACK_SPOTS_LOCAL[pos].depth, FALLBACK_SPOTS_LOCAL[pos].width);
  });

  // Ligne arrière : Libéro/Central en 5, R4 arrière en 6 (Pipe), Passeur/Pointu arrière en 1
  BACK_ROW.forEach((pos) => {
    const role = onCourt[pos]?.role;
    if (role === 'libero' || role === 'middle') assign(pos, 2.4, 1.7);
    else if (role === 'outside') assign(pos, 3.4, 4.5);
    else if (role === 'opposite') assign(pos, 3.4, 7.7);
    else if (role === 'setter') assign(pos, 6.5, 6.3);
    else assign(pos, FALLBACK_SPOTS_LOCAL[pos].depth, FALLBACK_SPOTS_LOCAL[pos].width);
  });

  return coords;
}

/** Calcule les positions avant le service pour l'équipe qui sert. */
function computeServingFormationCoords(onCourt, serveStartLocal = null) {
  const coords = {};
  const start = serveStartLocal || DEFAULT_SERVE_START_LOCAL;
  coords.P1 = {
    depth: Math.min(-0.6, Math.max(-2.4, Number(start.depth) || DEFAULT_SERVE_START_LOCAL.depth)),
    width: Math.min(8.6, Math.max(0.4, Number(start.width) || DEFAULT_SERVE_START_LOCAL.width)),
  };

  // Avants regroupés près du filet prêts à permuter dès la frappe
  coords.P4 = { depth: 7.7, width: 2.3 };
  coords.P3 = { depth: 8.0, width: 4.5 };
  coords.P2 = { depth: 7.7, width: 6.7 };

  // Les 2 autres arrières en couverture défensive
  coords.P5 = { depth: 2.6, width: 2.2 };
  coords.P6 = { depth: 2.3, width: 5.0 };
  return coords;
}

/**
 * Vérifie qu'une formation respecte strictement les règles FIVB de non-croisement (overlap) :
 *   w(P4) < w(P3) < w(P2), w(P5) < w(P6) < w(P1), d(P4) > d(P5), d(P3) > d(P6), d(P2) > d(P1).
 */
export function isFormationOverlapLegal(localCoords) {
  if (!localCoords) return false;
  const c = localCoords;
  return (
    c.P4.width < c.P3.width &&
    c.P3.width < c.P2.width &&
    c.P5.width < c.P6.width &&
    c.P6.width < c.P1.width &&
    c.P4.depth > c.P5.depth &&
    c.P3.depth > c.P6.depth &&
    c.P2.depth > c.P1.depth
  );
}

/**
 * Calcule les jetons positionnés des 6 joueurs d'une équipe sur le terrain horizontal.
 *
 * @param {Object} params
 * @param {Object} params.onCourt - sortie de `resolveOnCourtWithLibero` ({ P1..P6 })
 * @param {string} params.setterPos - 'P1'..'P6'
 * @param {'serve'|'receive'|'base'} params.phase - phase tactique de cette équipe
 * @param {'home'|'away'} params.teamKey
 * @param {boolean} [params.courtFlipped=false]
 * @param {{depth:number,width:number}|null} [params.serveStartLocal=null]
 * @returns {Object[]} liste des 6 jetons avec coordonnées SVG et point de départ d'attaque fixe
 */
export function computeWorldCourtPositions({
  onCourt,
  setterPos = 'P1',
  phase = 'base',
  teamKey = 'home',
  courtFlipped = false,
  serveStartLocal = null,
} = {}) {
  const rot = normalizeRotationCode(setterPos);
  const courtSide = courtSideForTeam(teamKey, courtFlipped);

  let localMap;
  if (phase === 'serve') {
    localMap = computeServingFormationCoords(onCourt || {}, serveStartLocal);
  } else if (phase === 'receive') {
    localMap = matchesStandard51Template(onCourt || {}, rot)
      ? WORLD_51_RECEPTION_TEMPLATES[rot]
      : computeAdaptiveReceptionCoords(onCourt || {});
  } else {
    localMap = computeSpecialtyBaseCoords(onCourt || {});
  }

  return COURT_POSITIONS.map((pos) => {
    const slot = onCourt?.[pos] || {
      position: pos,
      number: null,
      name: '',
      first: '',
      role: 'universal',
      isLibero: false,
      replacedNumber: null,
      row: BACK_ROW.includes(pos) ? 'back' : 'front',
    };
    const local = localMap[pos] || FALLBACK_SPOTS_LOCAL[pos];
    const svgPt = localToSvg(local, courtSide);
    const attackSlot = resolvePlayerAttackSlot(slot);
    const originLocal = FIXED_ATTACK_ORIGINS_LOCAL[attackSlot] || FIXED_ATTACK_ORIGINS_LOCAL['4'];
    const attackOriginSvg = localToSvg(originLocal, courtSide);

    return {
      ...slot,
      teamKey,
      courtSide,
      localDepth: local.depth,
      localWidth: local.width,
      x: svgPt.x,
      y: svgPt.y,
      isServer: phase === 'serve' && pos === 'P1',
      isPrimaryReceiver:
        phase === 'receive' && ['outside', 'libero'].includes(slot.role),
      attackSlot,
      attackOriginLabel: originLocal.label,
      attackOriginZone: originLocal.zone,
      attackOrigin: attackOriginSvg,
    };
  });
}

/**
 * Calcule toutes les métadonnées de zone/coordonnées DataVolley 4 d'une trajectoire
 * entre deux points SVG du terrain horizontal.
 */
export function buildTrajectoryPayload(startSvg, endSvg, shooterTeam = 'home', courtFlipped = false) {
  const shooterSide = courtSideForTeam(shooterTeam, courtFlipped);
  const targetSide = shooterSide === 'left' ? 'right' : 'left';
  // `zoneFromPoint` utilise 'home' pour moitié gauche et 'away' pour moitié droite
  const shooterZoneRef = shooterSide === 'left' ? 'home' : 'away';
  const landedOpponentHalf =
    targetSide === 'right' ? endSvg.x >= NET_X : endSvg.x <= NET_X;
  const endZoneRef = landedOpponentHalf
    ? targetSide === 'left'
      ? 'home'
      : 'away'
    : shooterZoneRef;

  const startZone = startSvg ? zoneFromPoint(startSvg, shooterZoneRef) : null;
  const endZone = endSvg ? zoneFromPoint(endSvg, endZoneRef) : null;
  const endSubzone = endSvg ? subzoneFromPoint(endSvg, endZoneRef) : '';

  const canonicalStart = toCanonicalTrajectoryPoint(startSvg, shooterSide);
  const canonicalEnd = toCanonicalTrajectoryPoint(endSvg, shooterSide);
  const dvStart = canonicalStart ? toDv100Coords(canonicalStart) : { x: null, y: null };
  const dvEnd = canonicalEnd ? toDv100Coords(canonicalEnd) : { x: null, y: null };

  return {
    start_zone: startZone || null,
    end_zone: endZone || null,
    end_subzone: endSubzone || null,
    // Coordonnées canoniques (tireur à gauche -> cible à droite) compatibles avec TrajectoryCourt & DV4 100x100
    start_x: dvStart.x,
    start_y: dvStart.y,
    end_x: dvEnd.x,
    end_y: dvEnd.y,
    canonical_start: canonicalStart,
    canonical_end: canonicalEnd,
    // Coordonnées brutes sur le terrain horizontal au moment de la frappe
    raw_start: startSvg ? { x: round1(startSvg.x), y: round1(startSvg.y) } : null,
    raw_end: endSvg ? { x: round1(endSvg.x), y: round1(endSvg.y) } : null,
  };
}
