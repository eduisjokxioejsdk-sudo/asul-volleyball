// ============================================================================
// Export d'une fiche de trajectoire en dossier ZIP autonome (lecture seule).
//
// Le visualiseur reprend les fonctions de la consultation de l'application :
// onglets d'équipe, Services / Attaque, modes Flèches / HeatMap, filtre par
// notations DataVolley (#, +, !, 0, -, /, =), agrandissement et désignation
// d'une zone au glissement de la souris.
// ============================================================================

import { normalizeAttackType, normalizeResultForKind, rosterOf } from './trajectory.js';

/** Nom de fichier sûr pour un nom de match (« A vs B » → « a-vs-b »). */
export function slugify(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Une flèche acceptée telle quelle (start/via/end) ou en colonnes (start_x…). */
function normalizeShot(shot) {
  const start = shot?.start || { x: shot?.start_x, y: shot?.start_y };
  const rawVia = shot?.via || (shot?.via_x != null && shot?.via_y != null ? { x: shot.via_x, y: shot.via_y } : null);
  const via = rawVia && Number.isFinite(Number(rawVia.x)) && Number.isFinite(Number(rawVia.y))
    ? { x: Number(rawVia.x), y: Number(rawVia.y) }
    : null;
  const kind = shot?.kind === 'attack' ? 'attack' : 'serve';
  const end = shot?.end || { x: shot?.end_x, y: shot?.end_y };
  return {
    team_side: shot?.team_side === 'away' ? 'away' : 'home',
    player_number: Number(shot?.player_number) || 0,
    kind,
    start: { x: Number(start?.x) || 0, y: Number(start?.y) || 0 },
    via,
    end: { x: Number(end?.x) || 0, y: Number(end?.y) || 0 },
    result: normalizeResultForKind(shot?.result, kind),
    serve_type: kind === 'serve' ? (shot?.serve_type === 'float' ? 'float' : 'smashed') : null,
    attack_type: kind === 'attack' ? normalizeAttackType(shot?.attack_type, shot?.result) : null,
  };
}

/**
 * Données du visualiseur : nom du match, les deux équipes (avec effectif) et
 * toutes les flèches. `away` vaut null quand la fiche n'a qu'une équipe.
 */
export function buildTrajectoryData(match, shots = []) {
  const homeTeam = match?.home_team || null;
  const awayTeam = match?.away_team || null;
  const hasAway = !!(awayTeam || match?.away_team_id);
  const teamOf = (s) => (s === 'home' ? homeTeam : awayTeam);
  const nameOf = (s) =>
    teamOf(s)?.name ||
    (s === 'home' ? match?.team1_name : match?.team2_name) ||
    (s === 'home' ? 'Équipe 1' : 'Équipe 2');
  const players = (s) => rosterOf(teamOf(s)).map((p) => ({ number: p.number, name: p.name, role: p.role }));

  return {
    name: match?.name || 'Fiche de trajectoire',
    generatedAt: new Date().toISOString(),
    home: { name: nameOf('home'), players: players('home') },
    away: hasAway ? { name: nameOf('away'), players: players('away') } : null,
    shots: (shots || []).map(normalizeShot),
  };
}

/** Contenu du fichier data.js (le '<' est échappé : jamais de balise fermante). */
export function renderDataScript(data) {
  return `window.TRAJ_DATA = ${JSON.stringify(data).replace(/</g, '\\u003c')};\n`;
}

/** Page du visualiseur : un conteneur, la fenêtre d'agrandissement, 2 scripts. */
export const VIEWER_HTML = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Fiche de trajectoire</title>
  <link rel="stylesheet" href="trajectoires.css">
</head>
<body>
  <div id="app"></div>
  <div id="zoom" class="tj-zoom-overlay" hidden></div>
  <script src="data.js"></script>
  <script src="trajectoires.js"></script>
</body>
</html>
`;

/** Styles du visualiseur : mêmes couleurs et mêmes teintes que l'application. */
export const VIEWER_CSS = `/* Visualiseur de trajectoires — lecture seule, hors ligne. */
:root {
  --bg-deep: #151311;
  --bg-primary: #1b1917;
  --bg-secondary: #201e1b;
  --bg-tertiary: #262420;
  --accent: #c8965c;
  --accent-soft: #d4a76a;
  --text-primary: #e8e0d5;
  --text-secondary: #d4ccc0;
  --text-muted: #a09888;
  --border-subtle: rgba(232, 224, 213, 0.06);
  --border-hover: rgba(232, 224, 213, 0.12);
  --border-accent: rgba(200, 150, 92, 0.25);
  --radius: 10px;
  --radius-lg: 14px;
  --font-body: 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, monospace;
}
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: var(--font-body); background: var(--bg-deep); color: var(--text-primary); font-size: 15px; line-height: 1.5; min-height: 100vh; }
#app { max-width: 1500px; margin: 0 auto; padding: 20px 24px 64px; }

.tj-top { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 6px 0 16px; border-bottom: 1px solid var(--border-subtle); margin-bottom: 14px; }
.tj-title { display: flex; align-items: center; gap: 10px; font-size: 20px; }
.tj-badge { font-size: 11px; text-transform: uppercase; letter-spacing: 0.6px; color: var(--accent); border: 1px solid var(--border-accent); border-radius: 999px; padding: 2px 10px; }
.tj-teams { color: var(--text-muted); font-size: 13px; margin-left: auto; }

.tj-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }

.btn { display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 13px; font-weight: 600; color: var(--text-secondary); background: var(--bg-tertiary); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 7px 12px; cursor: pointer; transition: all 0.15s ease; }
.btn:hover { border-color: var(--border-hover); color: var(--text-primary); }
.btn-sm { padding: 5px 10px; font-size: 12px; }
.btn.primary { background: var(--accent); border-color: var(--accent); color: #151311; }
.tj-tab.active { background: var(--accent); border-color: var(--accent); color: #151311; }

.tj-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 12px; background: var(--bg-secondary); border: 1px solid var(--border-subtle); border-radius: var(--radius); position: sticky; top: 0; z-index: 20; }
.tj-kindtabs { display: flex; gap: 4px; }
.tj-toolbar-team { color: var(--text-secondary); font-size: 13px; font-weight: 600; }
.tj-spacer { flex: 1; }

.tj-zone-filter { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-secondary); }
.tj-zone-filter-label { font-weight: 700; }
.tj-zone-filter select { font: inherit; font-size: 12px; padding: 5px 8px; border: 1px solid var(--border-hover); border-radius: var(--radius); background: var(--bg-tertiary); color: var(--text-primary); }

.tj-filter-menu { position: relative; }
.tj-filter-dropdown { position: absolute; right: 0; top: calc(100% + 6px); width: 250px; background: var(--bg-tertiary); border: 1px solid var(--border-hover); border-radius: var(--radius); padding: 8px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45); display: none; z-index: 30; }
.tj-filter-menu.open .tj-filter-dropdown { display: block; }
.tj-filter-item { display: flex; align-items: center; gap: 8px; width: 100%; background: none; border: none; color: var(--text-secondary); font: inherit; font-size: 13px; padding: 7px 8px; border-radius: 6px; cursor: pointer; text-align: left; }
.tj-filter-item:hover { background: rgba(255, 255, 255, 0.05); }
.tj-filter-item.off { opacity: 0.45; }
.tj-filter-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
.tj-filter-check { width: 14px; font-family: var(--font-mono); }
.tj-filter-actions { display: flex; gap: 6px; margin-top: 6px; border-top: 1px solid var(--border-subtle); padding-top: 6px; }

.tj-recap { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 12px 0; font-size: 13px; color: var(--text-muted); }
.tj-recap-label { font-weight: 600; color: var(--text-secondary); }
.tj-chip { font-size: 11px; font-weight: 700; border: 1px solid; border-radius: 999px; padding: 2px 8px; }
.tj-notation-pill { display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 11.5px; font-weight: 700; border: 1.5px solid var(--border-hover); border-radius: 999px; padding: 3px 10px; color: var(--text-secondary); background: rgba(255,255,255,0.03); cursor: pointer; }
.tj-notation-pill.active { border-color: var(--accent); color: var(--text-primary); background: rgba(200,150,92,0.16); }
.tj-notation-pill.muted { opacity: 0.45; }

.tj-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(236px, 1fr)); gap: 12px; align-items: start; }
.tj-card { display: flex; flex-direction: column; gap: 8px; background: var(--bg-secondary); border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); padding: 10px; }
.tj-card.tj-kind-serve { border-top: 3px solid rgba(88, 124, 172, 0.65); }
.tj-card.tj-kind-attack { border-top: 3px solid rgba(200, 150, 92, 0.65); }
.tj-card-head { display: flex; align-items: center; gap: 8px; }
.tj-number { font-family: var(--font-mono); font-weight: 700; font-size: 13px; border: 2px solid; border-radius: 6px; padding: 0 5px; min-width: 26px; text-align: center; }
.tj-name { font-weight: 600; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tj-role { font-size: 11px; font-weight: 700; }
.tj-card-actions { display: inline-flex; gap: 4px; }
.tj-card-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 20px; }
.tj-hint { color: var(--text-muted); font-size: 12px; }

.tj-court-svg { width: 100%; height: auto; border-radius: 8px; background: rgba(255, 255, 255, 0.02); cursor: crosshair; touch-action: none; }
.tj-court-svg.heatmap { cursor: default; }
.tj-court-svg.tj-kind-serve { background: rgba(88, 124, 172, 0.16); }
.tj-court-svg.tj-kind-attack { background: rgba(200, 150, 92, 0.15); }
.tj-court-free { fill: rgba(200, 150, 92, 0.05); }
.tj-kind-serve .tj-court-free { fill: rgba(88, 124, 172, 0.07); }
.tj-kind-attack .tj-court-free { fill: rgba(200, 150, 92, 0.07); }
.tj-court-field { fill: rgba(255, 255, 255, 0.03); }
.tj-kind-serve .tj-court-field { fill: rgba(140, 175, 215, 0.09); }
.tj-kind-attack .tj-court-field { fill: rgba(200, 150, 92, 0.1); }
.tj-court-kind { fill: #9fb4d0; letter-spacing: 0.6px; }
.tj-kind-attack .tj-court-kind { fill: var(--accent-soft); }
.tj-court-big { width: auto; height: min(82vh, 740px); max-width: 100%; margin: 0 auto; display: block; }

.tj-sel-rect { fill: rgba(192, 38, 255, 0.16); stroke: #c026ff; stroke-width: 0.8; stroke-dasharray: 3 2; pointer-events: none; }
.tj-sel-count { display: inline-flex; align-items: center; gap: 5px; border: 1px solid #c026ff; border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 700; color: #ecc0ff; background: rgba(192, 38, 255, 0.2); }
.tj-sel-count[hidden] { display: none; }

.tj-zoom-overlay { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.72); display: flex; align-items: center; justify-content: center; padding: 24px; z-index: 100; }
.tj-zoom-overlay[hidden] { display: none; }
.tj-zoom { background: var(--bg-primary); border: 1px solid var(--border-hover); border-radius: var(--radius-lg); padding: 16px 18px; width: min(640px, 96vw); max-height: 94vh; overflow: auto; display: flex; flex-direction: column; gap: 10px; }

.tj-foot { margin-top: 24px; color: var(--text-muted); font-size: 12px; text-align: center; }
@media (max-width: 720px) { .tj-grid { grid-template-columns: 1fr; } }
`;

/** Logique du visualiseur : terrains, onglets, notations DataVolley, HeatMap et agrandissement. */
export const VIEWER_JS = `(function () {
  'use strict';

  var D = window.TRAJ_DATA;
  var app = document.getElementById('app');
  var zoomEl = document.getElementById('zoom');
  if (!D || !app || !zoomEl) return;

  // ---- Catalogues DataVolley (identiques à l'application) ----------------
  var LEGACY = {
    point: '#', block_out: '#', feinte_point: '#',
    continuite: '+', contre_rejoue: '+', feinte_continuite: '+',
    contree: '/', faute: '=', out: '='
  };
  var MARKERS = [
    { key: 'hash', color: '#34a853' },
    { key: 'plus', color: '#4285f4' },
    { key: 'excl', color: '#4285f4' },
    { key: 'zero-attack', color: '#ff8f00' },
    { key: 'zero-serve', color: '#4285f4' },
    { key: 'minus', color: '#4285f4' },
    { key: 'slash', color: '#ea4335' },
    { key: 'eq', color: '#ea4335' }
  ];
  var SERVE_RESULTS = ['#', '+', '!', '0', '-', '='];
  var ATTACK_RESULTS = ['#', '+', '0', '/', '='];
  var ROLE_COLORS = { setter: '#4c9be8', opposite: '#e8a33d', outside: '#5fbf87', middle: '#b06fd6', libero: '#e8734c', universal: '#8b8b8b' };
  var ROLE_SHORT = { setter: 'PAS', opposite: 'POI', outside: 'RÉC', middle: 'CEN', libero: 'LIB', universal: 'POL' };

  function normRes(id, kind) {
    var m = LEGACY[id] || id || '=';
    if (kind === 'serve' && m === '/') return '+';
    return m;
  }
  function resultMeta(id, kind) {
    var m = normRes(id, kind);
    if (m === '#') return { short: '#', label: kind === 'serve' ? '# — Ace' : '# — Attaque gagnante', color: '#34a853', marker: 'hash', arc: false };
    if (m === '+') return { short: '+', label: '+ — Positif', color: '#4285f4', marker: 'plus', arc: false };
    if (m === '!') return { short: '!', label: '! — Moyen (!)', color: '#4285f4', marker: 'excl', arc: false };
    if (m === '0') {
      return kind === 'serve'
        ? { short: '0', label: '0 — Service neutre', color: '#4285f4', marker: 'zero-serve', arc: false }
        : { short: '0', label: '0 — Attaque rejouée', color: '#ff8f00', marker: 'zero-attack', arc: false };
    }
    if (m === '-') return { short: '-', label: '- — Négatif (-)', color: '#4285f4', marker: 'minus', arc: false };
    if (m === '/') return { short: '/', label: '/ — Contre gagnant', color: '#ea4335', marker: 'slash', arc: false };
    return { short: '=', label: '= — Faute (out / filet)', color: '#ea4335', marker: 'eq', arc: false };
  }

  // ---- Géométrie du terrain VERTICAL (1 unité = 10 cm, 9 m × 18 m) -------
  var U = 10, M = 9, FREE = 5;
  var LEFT_X = FREE;
  var NET_X = FREE + M * U;
  var RIGHT_X = FREE + M * 2 * U;
  var ATTACK = 3 * U;
  var ATTACK_M = 3;
  var CANON_SUM = LEFT_X + RIGHT_X; // 190
  var MARGIN_X = 16, MARGIN_Y = 22;
  var VCOURT = { x: FREE, y: LEFT_X, w: M * U, h: RIGHT_X - LEFT_X, left: FREE, right: FREE + M * U, top: LEFT_X, netY: NET_X, bottom: RIGHT_X, attack: ATTACK };
  var VIEWBOX = { x: VCOURT.x - MARGIN_X, y: VCOURT.y - MARGIN_Y, w: VCOURT.w + MARGIN_X * 2, h: VCOURT.h + MARGIN_Y * 2 };
  var ZONE_CELLS = { 4: [7.5, 1.5], 3: [7.5, 4.5], 2: [7.5, 7.5], 7: [4.5, 1.5], 8: [4.5, 4.5], 9: [4.5, 7.5], 5: [1.5, 1.5], 6: [1.5, 4.5], 1: [1.5, 7.5] };
  var ARC_BULGE = 32;
  var COURT_MID_Y = FREE + (M * U) / 2;
  var SELECT = '#c026ff';
  var seq = 0;

  function r1(v) { return Math.round(v * 10) / 10; }
  function toVert(p) { return { x: r1(p.y), y: r1(CANON_SUM - p.x) }; }
  function fromVert(vp) { return { x: r1(CANON_SUM - vp.y), y: r1(vp.x) }; }
  function rectToVert(rc) { return { x: r1(rc.y), y: r1(CANON_SUM - (rc.x + rc.w)), w: r1(rc.h), h: r1(rc.w) }; }
  function xyFrom(depth, width, side) {
    if (side === 'left') return { x: LEFT_X + depth * U, y: FREE + width * U };
    return { x: RIGHT_X - depth * U, y: FREE + (M - width) * U };
  }
  function straightPath(from, to) {
    return 'M ' + r1(from.x) + ' ' + r1(from.y) + ' L ' + r1(to.x) + ' ' + r1(to.y);
  }
  function arcControl(from, to) {
    var dx = to.x - from.x, dy = to.y - from.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var midX = (from.x + to.x) / 2, midY = (from.y + to.y) / 2;
    var px = -dy / len, py = dx / len;
    var bas = py > 0;
    var haut = from.y <= COURT_MID_Y && to.y <= COURT_MID_Y;
    var dir = (haut ? !bas : bas) ? 1 : -1;
    return { x: midX + px * ARC_BULGE * dir, y: midY + py * ARC_BULGE * dir };
  }
  function arcPath(from, to) {
    var c = arcControl(from, to);
    return 'M ' + r1(from.x) + ' ' + r1(from.y) + ' Q ' + r1(c.x) + ' ' + r1(c.y) + ' ' + r1(to.x) + ' ' + r1(to.y);
  }
  function isFeint(shot) {
    if (!shot || shot.kind !== 'attack') return false;
    return shot.attack_type === 'feinte' || shot.result === 'feinte_point' || shot.result === 'feinte_continuite';
  }
  function shotPath(shot) {
    var vs = toVert(shot.start), ve = toVert(shot.end);
    if (shot.via && isFinite(shot.via.x) && isFinite(shot.via.y)) {
      var vv = toVert(shot.via);
      return 'M ' + r1(vs.x) + ' ' + r1(vs.y) + ' L ' + r1(vv.x) + ' ' + r1(vv.y) + ' L ' + r1(ve.x) + ' ' + r1(ve.y);
    }
    if (isFeint(shot)) {
      var vc = toVert(arcControl(shot.start, shot.end));
      return 'M ' + r1(vs.x) + ' ' + r1(vs.y) + ' Q ' + r1(vc.x) + ' ' + r1(vc.y) + ' ' + r1(ve.x) + ' ' + r1(ve.y);
    }
    return straightPath(vs, ve);
  }

  // ---- HeatMap thermique -------------------------------------------------
  var HEAT_STOPS = [
    { t: 0.0, r: 14, g: 165, b: 233 },
    { t: 0.28, r: 6, g: 182, b: 212 },
    { t: 0.5, r: 34, g: 197, b: 94 },
    { t: 0.72, r: 250, g: 204, b: 21 },
    { t: 0.88, r: 249, g: 115, b: 22 },
    { t: 1.0, r: 239, g: 68, b: 68 }
  ];
  function heatColor(t) {
    var c = Math.max(0, Math.min(1, t || 0));
    for (var i = 0; i < HEAT_STOPS.length - 1; i += 1) {
      var a = HEAT_STOPS[i], b = HEAT_STOPS[i + 1];
      if (c <= b.t || i === HEAT_STOPS.length - 2) {
        var u = Math.max(0, Math.min(1, (c - a.t) / ((b.t - a.t) || 1)));
        return 'rgb(' + Math.round(a.r + (b.r - a.r) * u) + ',' + Math.round(a.g + (b.g - a.g) * u) + ',' + Math.round(a.b + (b.b - a.b) * u) + ')';
      }
    }
    return 'rgb(239,68,68)';
  }
  function computeHeatmap(shots) {
    var step = 4, sigma = 11, twoSigmaSq = 2 * sigma * sigma, cutSq = (sigma * 2.8) * (sigma * 2.8);
    var raw = [], maxD = 0;
    for (var y = VIEWBOX.y; y < VIEWBOX.y + VIEWBOX.h; y += step) {
      var cy = y + step / 2;
      for (var x = VIEWBOX.x; x < VIEWBOX.x + VIEWBOX.w; x += step) {
        var cx = x + step / 2, sum = 0;
        for (var i = 0; i < shots.length; i += 1) {
          var ve = toVert(shots[i].end);
          var dx = cx - ve.x, dy = cy - ve.y, dSq = dx * dx + dy * dy;
          if (dSq <= cutSq) sum += Math.exp(-dSq / twoSigmaSq);
        }
        if (sum > 0.02) { raw.push({ x: r1(x), y: r1(y), v: sum }); if (sum > maxD) maxD = sum; }
      }
    }
    var out = [], den = maxD || 1;
    for (var j = 0; j < raw.length; j += 1) {
      var t = raw[j].v / den;
      if (t >= 0.08) out.push({ x: raw[j].x, y: raw[j].y, w: step + 0.5, h: step + 0.5, color: heatColor(t), op: Math.round(Math.min(0.86, 0.16 + 0.7 * Math.pow(t, 0.85)) * 100) / 100 });
    }
    return out;
  }

  // ---- Désignation d'une zone (mêmes règles que l'application) -----------
  function normalizeRect(a, b) {
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
  }
  function segmentHitsRect(a, b, rect) {
    var xmin = rect.x, xmax = rect.x + rect.w, ymin = rect.y, ymax = rect.y + rect.h;
    var dx = b.x - a.x, dy = b.y - a.y, t0 = 0, t1 = 1;
    function clip(p, q) {
      if (p === 0) return q >= 0;
      var t = q / p;
      if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else { if (t < t0) return false; if (t < t1) t1 = t; }
      return true;
    }
    return clip(-dx, a.x - xmin) && clip(dx, xmax - a.x) && clip(-dy, a.y - ymin) && clip(dy, ymax - a.y);
  }
  function shotPoints(shot) {
    if (shot.via && isFinite(shot.via.x) && isFinite(shot.via.y)) return [shot.start, shot.via, shot.end];
    if (!isFeint(shot)) return [shot.start, shot.end];
    var c = arcControl(shot.start, shot.end);
    var pts = [];
    for (var i = 0; i <= 8; i += 1) {
      var t = i / 8, u = 1 - t;
      pts.push({
        x: u * u * shot.start.x + 2 * u * t * c.x + t * t * shot.end.x,
        y: u * u * shot.start.y + 2 * u * t * c.y + t * t * shot.end.y
      });
    }
    return pts;
  }
  function shotHitsRect(shot, rect) {
    if (!shot || !rect) return false;
    var pts = shotPoints(shot);
    for (var i = 0; i < pts.length - 1; i += 1) {
      if (segmentHitsRect(pts[i], pts[i + 1], rect)) return true;
    }
    return false;
  }
  function selectedIndexes(shots, rect) {
    var list = shots || [];
    if (!rect || (rect.w <= 0 && rect.h <= 0)) return [];
    var out = [];
    for (var i = 0; i < list.length; i += 1) {
      if (shotHitsRect(list[i], rect)) out.push(i);
    }
    return out;
  }
  function resultColor(id, kind) { return resultMeta(id, kind).color; }
  function resultLabel(id, kind) { return resultMeta(id, kind).label; }
  function resultsFor(kind) { return kind === 'serve' ? SERVE_RESULTS : ATTACK_RESULTS; }
  function roleColor(r) { return ROLE_COLORS[r] || ROLE_COLORS.universal; }
  function roleShort(r) { return ROLE_SHORT[r] || 'POL'; }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var ATTACK_START_ZONES = [
    { id: '4', label: '4 — avant gauche' },
    { id: 'decalee', label: 'Décalée' },
    { id: 'fixe_avant', label: 'Fixe avant' },
    { id: 'fixe_arriere', label: 'Fixe arrière' },
    { id: '2', label: '2 — avant droit' },
    { id: '6', label: '6 — arrière centre' },
    { id: '1', label: '1 — arrière droit' }
  ];

  function attackZone(start) {
    if (!start) return null;
    var fromRight = start.x > NET_X;
    var depth = fromRight ? (RIGHT_X - start.x) / U : (start.x - LEFT_X) / U;
    var width = fromRight ? M - (start.y - FREE) / U : (start.y - FREE) / U;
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

  function filterByZone(shots, zones) {
    var wanted = zones || [];
    if (wanted.length === 0) return shots;
    return shots.filter(function (s) {
      return s.kind !== 'attack' || wanted.indexOf(attackZone(s.start)) > -1;
    });
  }

  var SERVE_TYPES = [{ id: 'smashed', label: 'Smashé' }, { id: 'float', label: 'Flottant' }];
  function filterByServeType(shots, serveType) {
    if (!serveType || serveType === 'all') return shots;
    return shots.filter(function (s) {
      return s.kind !== 'serve' || (s.serve_type === 'float' ? 'float' : 'smashed') === serveType;
    });
  }

  var ATTACK_TYPES = [{ id: 'normal', label: 'Frappée' }, { id: 'feinte', label: 'Feinte' }];
  function filterByAttackType(shots, attackType) {
    if (!attackType || attackType === 'all') return shots;
    return shots.filter(function (s) {
      return s.kind !== 'attack' || (isFeint(s) ? 'feinte' : 'normal') === attackType;
    });
  }

  // ---- État --------------------------------------------------------------
  var hasAway = !!D.away;
  var state = { side: 'home', kind: 'serve', mode: 'arrows', hidden: [], zone: 'all', serveType: 'all', attackType: 'all', filterOpen: false };

  function teamOf(side) { return side === 'away' ? D.away : D.home; }
  function teamName(side) {
    var t = teamOf(side);
    return (t && t.name) || (side === 'away' ? 'Équipe 2' : 'Équipe 1');
  }
  function roster(side) {
    var t = teamOf(side);
    var list = (t && t.players) ? t.players.slice() : [];
    return list.filter(function (p) { return Number(p.number) > 0; })
      .sort(function (a, b) { return Number(a.number) - Number(b.number); });
  }
  function opponentSide(side) { return side === 'home' ? 'away' : 'home'; }
  function isHidden(id) { return state.hidden.indexOf(id) > -1; }
  function sideShots(side, kind) {
    return D.shots.filter(function (s) { return s.team_side === side && s.kind === kind; });
  }
  function zoneShots(side, kind) {
    var byZone = filterByZone(sideShots(side, kind), state.zone === 'all' ? [] : [state.zone]);
    return filterByAttackType(filterByServeType(byZone, state.serveType), state.attackType);
  }
  function shownShots(side, kind) {
    return zoneShots(side, kind).filter(function (s) { return !isHidden(normRes(s.result, s.kind)); });
  }
  function playerShots(side, kind, number) {
    return shownShots(side, kind).filter(function (s) { return Number(s.player_number) === Number(number); });
  }
  function countBy(list) {
    var out = {};
    for (var i = 0; i < list.length; i += 1) {
      var k = normRes(list[i].result, list[i].kind);
      out[k] = (out[k] || 0) + 1;
    }
    return out;
  }
  function teamsLabels(side) {
    return { left: teamName(side), right: hasAway ? teamName(opponentSide(side)) : '' };
  }

  // ---- Terrain -----------------------------------------------------------
  function courtKey(side, kind, number) { return side + '|' + kind + '|' + number; }

  function courtSvg(side, kind, shots, big, number) {
    seq += 1;
    var mid = 'tjm' + seq;
    var key = courtKey(side, kind, number);
    courtShots[key] = shots;
    var isHeat = state.mode === 'heatmap';
    var teams = teamsLabels(side);
    var out = [];
    out.push('<svg viewBox="' + VIEWBOX.x + ' ' + VIEWBOX.y + ' ' + VIEWBOX.w + ' ' + VIEWBOX.h + '" class="tj-court-svg tj-kind-' + kind + (isHeat ? ' heatmap' : '') + (big ? ' tj-court-big' : '') + '" preserveAspectRatio="xMidYMid meet" role="img"' + (isHeat ? '' : ' data-court="' + esc(key) + '"') + ' aria-label="Terrain — ' + esc(teams.left) + '">');
    out.push('<defs>');
    MARKERS.forEach(function (m) {
      out.push('<marker id="' + mid + '-' + m.key + '" viewBox="0 0 8 8" refX="6.6" refY="4" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M 0 0 L 8 4 L 0 8 z" fill="' + m.color + '"></path></marker>');
    });
    out.push('<marker id="' + mid + '-sel" viewBox="0 0 8 8" refX="6.6" refY="4" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M 0 0 L 8 4 L 0 8 z" fill="' + SELECT + '"></path></marker>');
    if (isHeat) out.push('<filter id="' + mid + '-hb" x="-15%" y="-15%" width="130%" height="130%"><feGaussianBlur stdDeviation="2.6"></feGaussianBlur></filter>');
    out.push('</defs>');
    out.push('<rect class="tj-court-free" x="' + VIEWBOX.x + '" y="' + VIEWBOX.y + '" width="' + VIEWBOX.w + '" height="' + VIEWBOX.h + '" rx="4"></rect>');
    out.push('<rect class="tj-court-field" x="' + VCOURT.x + '" y="' + VCOURT.y + '" width="' + VCOURT.w + '" height="' + VCOURT.h + '" stroke="none"></rect>');
    if (isHeat && shots.length > 0) {
      var cells = computeHeatmap(shots);
      out.push('<g filter="url(#' + mid + '-hb)">');
      cells.forEach(function (c) {
        out.push('<rect x="' + c.x + '" y="' + c.y + '" width="' + c.w + '" height="' + c.h + '" fill="' + c.color + '" fill-opacity="' + c.op + '"></rect>');
      });
      out.push('</g>');
    }
    out.push('<rect x="' + VCOURT.x + '" y="' + VCOURT.y + '" width="' + VCOURT.w + '" height="' + VCOURT.h + '" fill="none" stroke="#e8e0d5" stroke-width="1.2"></rect>');
    out.push('<line x1="' + VCOURT.left + '" y1="' + (VCOURT.netY - VCOURT.attack) + '" x2="' + VCOURT.right + '" y2="' + (VCOURT.netY - VCOURT.attack) + '" stroke="#e8e0d5" stroke-width="0.8" opacity="0.8"></line>');
    out.push('<line x1="' + VCOURT.left + '" y1="' + (VCOURT.netY + VCOURT.attack) + '" x2="' + VCOURT.right + '" y2="' + (VCOURT.netY + VCOURT.attack) + '" stroke="#e8e0d5" stroke-width="0.8" opacity="0.8"></line>');
    out.push('<rect x="' + (VCOURT.left - 4) + '" y="' + (VCOURT.netY - 0.9) + '" width="' + (VCOURT.w + 8) + '" height="1.8" fill="#c8965c" opacity="0.32"></rect>');
    out.push('<line x1="' + (VCOURT.left - 3.5) + '" y1="' + VCOURT.netY + '" x2="' + (VCOURT.right + 3.5) + '" y2="' + VCOURT.netY + '" stroke="#e8e0d5" stroke-width="0.8" opacity="0.8"></line>');
    ['left', 'right'].forEach(function (s) {
      Object.keys(ZONE_CELLS).forEach(function (zone) {
        var cell = ZONE_CELLS[zone];
        var p = toVert(xyFrom(cell[0], cell[1], s));
        out.push('<text x="' + p.x + '" y="' + (p.y + 1.4) + '" text-anchor="middle" font-size="3.8" font-weight="700" fill="#a09888" opacity="0.38">' + zone + '</text>');
      });
    });
    out.push('<text class="tj-court-kind" x="' + VCOURT.left + '" y="' + (VCOURT.top - 13) + '" font-size="4.4" font-weight="800">' + (kind === 'serve' ? 'SERVICES' : 'ATTAQUE') + (isHeat ? ' · HEATMAP' : '') + '</text>');
    out.push('<text x="' + (VCOURT.left + VCOURT.w / 2) + '" y="' + (VCOURT.top - 5.5) + '" text-anchor="middle" font-size="4.7" font-weight="800" fill="#a09888">' + esc(teams.right || 'Adversaire') + '</text>');
    out.push('<text x="' + (VCOURT.left + VCOURT.w / 2) + '" y="' + (VCOURT.bottom + 10.5) + '" text-anchor="middle" font-size="5" font-weight="800" fill="#e8e0d5">▲ ' + esc(teams.left) + '</text>');
    if (isHeat) {
      shots.forEach(function (shot) {
        var ve = toVert(shot.end);
        out.push('<circle cx="' + ve.x + '" cy="' + ve.y + '" r="1.15" fill="#ffffff" fill-opacity="0.82" stroke="rgba(15,15,18,0.72)" stroke-width="0.35"></circle>');
      });
    } else {
      shots.forEach(function (shot, index) {
        var meta = resultMeta(shot.result, shot.kind);
        var color = meta.color;
        var d = shotPath(shot);
        var vs = toVert(shot.start), ve = toVert(shot.end);
        var vv = (shot.via && isFinite(shot.via.x) && isFinite(shot.via.y)) ? toVert(shot.via) : null;
        var marker = mid + '-' + meta.marker;
        var isFloat = shot.kind === 'serve' && shot.serve_type === 'float';
        var dashAttr = isFloat ? ' stroke-dasharray="3.2 2.4"' : '';
        var typeNote = shot.kind === 'serve'
          ? ' (' + (isFloat ? 'Flottant' : 'Smashé') + ')'
          : (isFeint(shot) ? ' (Feinte)' : '');
        out.push('<g class="tj-shot" data-shot="' + index + '">');
        out.push('<title>' + esc(resultLabel(shot.result, shot.kind)) + typeNote + '</title>');
        out.push('<path class="tj-shot-halo" d="' + d + '" fill="none" stroke="' + SELECT + '" stroke-width="4.6" stroke-linecap="round" opacity="0"></path>');
        out.push('<path class="tj-shot-line" d="' + d + '" fill="none" stroke="' + color + '" stroke-width="1.5" stroke-linecap="round"' + dashAttr + ' marker-end="url(#' + marker + ')" data-color="' + color + '" data-marker="' + marker + '" data-marker-sel="' + mid + '-sel"></path>');
        out.push('<circle class="tj-shot-dot" cx="' + vs.x + '" cy="' + vs.y + '" r="1.5" fill="' + color + '" fill-opacity="0.8" data-color="' + color + '"></circle>');
        if (vv) out.push('<circle class="tj-shot-dot" cx="' + vv.x + '" cy="' + vv.y + '" r="1.3" fill="' + color + '" data-color="' + color + '"></circle>');
        out.push('<circle class="tj-shot-dot" cx="' + ve.x + '" cy="' + ve.y + '" r="1.1" fill="' + color + '" data-color="' + color + '"></circle>');
        out.push('</g>');
      });
    }
    out.push('<rect class="tj-sel-rect" x="0" y="0" width="0" height="0"></rect>');
    out.push('</svg>');
    return out.join('');
  }

  // ---- Cartes et barres --------------------------------------------------
  function renderCard(side, kind, player) {
    var shots = playerShots(side, kind, player.number);
    var counts = countBy(shots);
    var rc = roleColor(player.role);
    var name = player.name || ('N°' + player.number);
    var key = courtKey(side, kind, player.number);
    var out = [];
    out.push('<div class="tj-card tj-kind-' + kind + '">');
    out.push('<div class="tj-card-head">');
    out.push('<span class="tj-number" style="border-color:' + rc + '">' + player.number + '</span>');
    out.push('<span class="tj-name" title="' + esc(name) + '">' + esc(name) + '</span>');
    out.push('<span class="tj-role" style="color:' + rc + '">' + roleShort(player.role) + '</span>');
    out.push('<span class="tj-card-actions"><button type="button" class="btn btn-sm" data-zoom="' + side + '|' + kind + '|' + player.number + '" title="Agrandir le terrain">Agrandir</button></span>');
    out.push('</div>');
    out.push(courtSvg(side, kind, shots, false, player.number));
    out.push('<div class="tj-card-stats">');
    if (shots.length === 0) out.push('<span class="tj-hint">Aucune flèche pour ce joueur.</span>');
    else if (state.mode === 'heatmap') out.push('<span class="tj-hint">HeatMap · ' + shots.length + ' impact' + (shots.length > 1 ? 's' : '') + '</span>');
    else out.push('<span class="tj-hint">Glissez sur le terrain pour désigner une zone de flèches.</span>');
    out.push('<span class="tj-sel-count" data-sel-count="' + esc(key) + '" hidden></span>');
    resultsFor(kind).forEach(function (id) {
      if (counts[id] > 0) {
        var meta = resultMeta(id, kind);
        out.push('<span class="tj-chip" style="border-color:' + meta.color + ';color:' + meta.color + '">' + esc(meta.short) + ' ' + counts[id] + '</span>');
      }
    });
    out.push('</div></div>');
    return out.join('');
  }

  function renderTabs() {
    if (!hasAway) return '';
    var labels = { home: 'Équipe 1', away: 'Équipe 2' };
    var out = ['<nav class="tj-tabs">'];
    ['home', 'away'].forEach(function (side) {
      out.push('<button type="button" class="btn tj-tab' + (state.side === side ? ' active' : '') + '" data-side="' + side + '">' + labels[side] + ' · ' + esc(teamName(side)) + '</button>');
    });
    out.push('</nav>');
    return out.join('');
  }

  function renderToolbar() {
    var current = teamName(state.side);
    var opp = hasAway ? teamName(opponentSide(state.side)) : '';
    var hiddenCount = state.hidden.filter(function (id) { return resultsFor(state.kind).indexOf(id) > -1; }).length;
    var out = [];
    out.push('<div class="tj-toolbar tj-kind-' + state.kind + '">');
    out.push('<div class="tj-kindtabs">');
    [['serve', 'Services'], ['attack', 'Attaque']].forEach(function (k) {
      out.push('<button type="button" class="btn tj-tab' + (state.kind === k[0] ? ' active' : '') + '" data-kind="' + k[0] + '">' + k[1] + '</button>');
    });
    out.push('</div>');
    out.push('<div class="tj-kindtabs">');
    [['arrows', 'Flèches'], ['heatmap', 'HeatMap']].forEach(function (m) {
      out.push('<button type="button" class="btn tj-tab' + (state.mode === m[0] ? ' active' : '') + '" data-mode="' + m[0] + '">' + m[1] + '</button>');
    });
    out.push('</div>');
    out.push('<span class="tj-toolbar-team">' + esc(current) + (opp ? ' vs ' + esc(opp) : '') + '</span>');
    out.push('<span class="tj-spacer"></span>');
    if (state.kind === 'serve') {
      out.push('<label class="tj-zone-filter" title="Filtrer les services par type (smashé ou flottant)">');
      out.push('<span class="tj-zone-filter-label">Type de service</span>');
      out.push('<select data-serve-type="1">');
      out.push('<option value="all"' + (state.serveType === 'all' ? ' selected' : '') + '>Tous</option>');
      SERVE_TYPES.forEach(function (st) {
        out.push('<option value="' + st.id + '"' + (state.serveType === st.id ? ' selected' : '') + '>' + esc(st.label) + '</option>');
      });
      out.push('</select></label>');
    }
    if (state.kind === 'attack') {
      out.push('<label class="tj-zone-filter" title="Filtrer les attaques selon le type (frappée ou feinte)">');
      out.push('<span class="tj-zone-filter-label">Type d’attaque</span>');
      out.push('<select data-attack-type="1">');
      out.push('<option value="all"' + (state.attackType === 'all' ? ' selected' : '') + '>Toutes</option>');
      ATTACK_TYPES.forEach(function (at) {
        out.push('<option value="' + at.id + '"' + (state.attackType === at.id ? ' selected' : '') + '>' + esc(at.label) + '</option>');
      });
      out.push('</select></label>');
      out.push('<label class="tj-zone-filter" title="Trier les attaques selon l’endroit d’où part la flèche">');
      out.push('<span class="tj-zone-filter-label">Poste de départ</span>');
      out.push('<select data-zone="1">');
      out.push('<option value="all"' + (state.zone === 'all' ? ' selected' : '') + '>Tous</option>');
      ATTACK_START_ZONES.forEach(function (z) {
        out.push('<option value="' + z.id + '"' + (state.zone === z.id ? ' selected' : '') + '>' + esc(z.label) + '</option>');
      });
      out.push('</select></label>');
    }
    out.push('<div class="tj-filter-menu' + (state.filterOpen ? ' open' : '') + '">');
    out.push('<button type="button" class="btn btn-sm' + (hiddenCount > 0 ? ' primary' : '') + '" data-action="toggle-filter">Notations' + (hiddenCount > 0 ? ' (' + hiddenCount + ' masquée' + (hiddenCount > 1 ? 's' : '') + ')' : '') + '</button>');
    out.push('<div class="tj-filter-dropdown">');
    resultsFor(state.kind).forEach(function (id) {
      var visible = !isHidden(id);
      var meta = resultMeta(id, state.kind);
      out.push('<button type="button" class="tj-filter-item' + (visible ? '' : ' off') + '" data-result="' + esc(id) + '"><span class="tj-filter-check">' + (visible ? '✓' : '—') + '</span><span class="tj-filter-dot" style="background:' + meta.color + '"></span><span>' + esc(meta.label) + '</span></button>');
    });
    out.push('<div class="tj-filter-actions"><button type="button" class="btn btn-sm" data-action="show-all">Tout afficher</button><button type="button" class="btn btn-sm" data-action="hide-all">Tout masquer</button></div>');
    out.push('</div></div>');
    out.push('</div>');
    return out.join('');
  }

  function renderRecap() {
    var kindLabel = state.kind === 'serve' ? 'Services' : 'Attaque';
    var allZone = zoneShots(state.side, state.kind);
    var shots = shownShots(state.side, state.kind);
    var counts = countBy(allZone);
    var out = ['<div class="tj-recap">'];
    out.push('<span class="tj-recap-label">' + kindLabel + ' — ' + esc(teamName(state.side)) + ' · ' + shots.length + ' flèche' + (shots.length > 1 ? 's' : '') + '</span>');
    out.push('<button type="button" class="tj-notation-pill' + (state.hidden.length === 0 ? ' active' : '') + '" data-action="show-all">Toutes (' + allZone.length + ')</button>');
    resultsFor(state.kind).forEach(function (id) {
      var meta = resultMeta(id, state.kind);
      var active = !isHidden(id);
      out.push('<button type="button" class="tj-notation-pill ' + (active ? 'active' : 'muted') + '" style="' + (active ? 'border-color:' + meta.color + ';color:' + meta.color : '') + '" data-pill="' + esc(id) + '"><span class="tj-filter-dot" style="background:' + meta.color + '"></span><strong>' + esc(meta.short) + '</strong> ' + (counts[id] || 0) + '</button>');
    });
    out.push('</div>');
    return out.join('');
  }

  // ---- Rendu global ------------------------------------------------------
  function render() {
    selection = {};
    var list = roster(state.side);
    var out = [];
    out.push('<header class="tj-top"><div class="tj-title"><strong>' + esc(D.name) + '</strong><span class="tj-badge">Consultation</span></div><div class="tj-teams">' + esc(teamName('home')) + (hasAway ? ' · ' + esc(teamName('away')) : '') + '</div></header>');
    out.push(renderTabs());
    out.push(renderToolbar());
    out.push('<p class="tj-hint" style="margin:10px 0">Lecture seule : basculez entre Flèches et HeatMap et filtrez par notations DataVolley (#, +, !, 0, -, /, =).</p>');
    out.push(renderRecap());
    if (list.length === 0) {
      out.push('<div class="tj-hint">Aucun joueur dans l’effectif de cette équipe.</div>');
    } else {
      out.push('<div class="tj-grid">');
      list.forEach(function (p) { out.push(renderCard(state.side, state.kind, p)); });
      out.push('</div>');
    }
    out.push('<p class="tj-foot">Exporté le ' + esc((D.generatedAt || '').slice(0, 10)) + ' — consultation hors ligne.</p>');
    app.innerHTML = out.join('');
  }

  // ---- Désignation d'une zone (violet) -----------------------------------
  var selection = {};
  var courtShots = {};
  var drag = null;

  function applySelection(key) {
    var rect = selection[key] || null;
    var indexes = selectedIndexes(courtShots[key] || [], rect);
    var chosen = {};
    indexes.forEach(function (i) { chosen[i] = true; });
    var has = indexes.length > 0;

    Array.prototype.forEach.call(document.querySelectorAll('[data-court="' + key + '"]'), function (svg) {
      Array.prototype.forEach.call(svg.querySelectorAll('[data-shot]'), function (group) {
        var isSel = !!chosen[Number(group.getAttribute('data-shot'))];
        group.setAttribute('opacity', has && !isSel ? '0.22' : '1');
        var halo = group.querySelector('.tj-shot-halo');
        if (halo) halo.setAttribute('opacity', isSel ? '0.4' : '0');
        var line = group.querySelector('.tj-shot-line');
        if (line) {
          line.setAttribute('stroke', isSel ? SELECT : (line.getAttribute('data-color') || '#8b8b8b'));
          line.setAttribute('stroke-width', isSel ? '2.4' : '1.5');
          var marker = isSel ? line.getAttribute('data-marker-sel') : line.getAttribute('data-marker');
          if (marker) line.setAttribute('marker-end', 'url(#' + marker + ')');
        }
        Array.prototype.forEach.call(group.querySelectorAll('.tj-shot-dot'), function (dot) {
          dot.setAttribute('fill', isSel ? SELECT : (dot.getAttribute('data-color') || '#8b8b8b'));
        });
      });
      var box = svg.querySelector('.tj-sel-rect');
      if (box) {
        var vRect = rect ? rectToVert(rect) : null;
        box.setAttribute('x', vRect ? vRect.x : 0);
        box.setAttribute('y', vRect ? vRect.y : 0);
        box.setAttribute('width', vRect ? vRect.w : 0);
        box.setAttribute('height', vRect ? vRect.h : 0);
      }
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-sel-count="' + key + '"]'), function (badge) {
      if (has) {
        badge.textContent = indexes.length + ' flèche' + (indexes.length > 1 ? 's' : '') +
          ' sélectionnée' + (indexes.length > 1 ? 's' : '');
        badge.removeAttribute('hidden');
      } else {
        badge.textContent = '';
        badge.setAttribute('hidden', '');
      }
    });
  }

  function clearSelections() {
    Object.keys(courtShots).forEach(function (key) {
      if (selection[key]) {
        selection[key] = null;
        applySelection(key);
      }
    });
  }

  function pointFromEvent(svg, event) {
    var box = svg.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    var scale = Math.min(box.width / VIEWBOX.w, box.height / VIEWBOX.h);
    var rw = VIEWBOX.w * scale;
    var rh = VIEWBOX.h * scale;
    var ox = box.left + (box.width - rw) / 2;
    var oy = box.top + (box.height - rh) / 2;
    var vx = VIEWBOX.x + ((event.clientX - ox) / (rw || 1)) * VIEWBOX.w;
    var vy = VIEWBOX.y + ((event.clientY - oy) / (rh || 1)) * VIEWBOX.h;
    return fromVert({ x: vx, y: vy });
  }

  document.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || state.mode === 'heatmap') return;
    var svg = e.target && e.target.closest ? e.target.closest('[data-court]') : null;
    if (!svg) return;
    var point = pointFromEvent(svg, e);
    if (!point) return;
    drag = { key: svg.getAttribute('data-court'), from: point, svg: svg };
    selection[drag.key] = { x: point.x, y: point.y, w: 0, h: 0 };
    applySelection(drag.key);
    e.preventDefault();
  });

  document.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var point = pointFromEvent(drag.svg, e);
    if (!point) return;
    selection[drag.key] = normalizeRect(drag.from, point);
    applySelection(drag.key);
  });

  document.addEventListener('pointerup', function (e) {
    if (!drag) return;
    var key = drag.key;
    var from = drag.from;
    var svg = drag.svg;
    drag = null;
    var point = pointFromEvent(svg, e);
    if (!point) {
      selection[key] = null;
      applySelection(key);
      return;
    }
    var rect = normalizeRect(from, point);
    selection[key] = (rect.w < 1 && rect.h < 1) ? null : rect;
    applySelection(key);
  });

  document.addEventListener('pointercancel', function () {
    if (!drag) return;
    var key = drag.key;
    drag = null;
    selection[key] = null;
    applySelection(key);
  });

  // ---- Agrandissement ----------------------------------------------------
  function closeZoom() { zoomEl.hidden = true; zoomEl.innerHTML = ''; }
  function openZoom(side, kind, number) {
    var player = roster(side).filter(function (p) { return Number(p.number) === Number(number); })[0];
    if (!player) return;
    var shots = playerShots(side, kind, number);
    var name = player.name || ('N°' + player.number);
    var rc = roleColor(player.role);
    var out = [];
    out.push('<div class="tj-zoom">');
    out.push('<div class="tj-card-head"><span class="tj-number" style="border-color:' + rc + '">' + player.number + '</span><span class="tj-name">' + esc(name) + '</span><span class="tj-card-actions"><button type="button" class="btn btn-sm" data-action="close-zoom">Fermer</button></span></div>');
    out.push(courtSvg(side, kind, shots, true, number));
    out.push('<p class="tj-hint">Consultation : basculez entre Flèches et HeatMap ou filtrez par notations DataVolley.</p>');
    out.push('</div>');
    zoomEl.innerHTML = out.join('');
    zoomEl.hidden = false;
    if (state.mode !== 'heatmap') applySelection(courtKey(side, kind, number));
  }

  // ---- Interactions ------------------------------------------------------
  app.addEventListener('click', function (e) {
    var zoomBtn = e.target.closest('[data-zoom]');
    if (zoomBtn) {
      var parts = zoomBtn.getAttribute('data-zoom').split('|');
      openZoom(parts[0], parts[1], parts[2]);
      return;
    }
    var sideBtn = e.target.closest('[data-side]');
    if (sideBtn) { state.side = sideBtn.getAttribute('data-side'); state.hidden = []; render(); return; }
    var kindBtn = e.target.closest('[data-kind]');
    if (kindBtn) { state.kind = kindBtn.getAttribute('data-kind'); state.hidden = []; state.filterOpen = false; render(); return; }
    var modeBtn = e.target.closest('[data-mode]');
    if (modeBtn) { state.mode = modeBtn.getAttribute('data-mode'); render(); return; }
    var pillBtn = e.target.closest('[data-pill]');
    if (pillBtn) {
      var pid = pillBtn.getAttribute('data-pill');
      var allIds = resultsFor(state.kind);
      if (state.hidden.length === 0) {
        state.hidden = allIds.filter(function (x) { return x !== pid; });
      } else if (isHidden(pid)) {
        state.hidden = state.hidden.filter(function (x) { return x !== pid; });
      } else {
        var nxt = state.hidden.concat([pid]);
        state.hidden = nxt.length >= allIds.length ? [] : nxt;
      }
      render();
      return;
    }
    var resBtn = e.target.closest('[data-result]');
    if (resBtn) {
      var id = resBtn.getAttribute('data-result');
      state.hidden = isHidden(id) ? state.hidden.filter(function (x) { return x !== id; }) : state.hidden.concat([id]);
      render();
      return;
    }
    var actBtn = e.target.closest('[data-action]');
    if (actBtn) {
      var action = actBtn.getAttribute('data-action');
      if (action === 'toggle-filter') { state.filterOpen = !state.filterOpen; render(); }
      else if (action === 'show-all') { state.hidden = []; render(); }
      else if (action === 'hide-all') { state.hidden = resultsFor(state.kind).slice(); render(); }
    }
  });

  app.addEventListener('change', function (e) {
    var zoneSel = e.target && e.target.closest ? e.target.closest('[data-zone]') : null;
    if (zoneSel) {
      state.zone = zoneSel.value;
      render();
      return;
    }
    var stSel = e.target && e.target.closest ? e.target.closest('[data-serve-type]') : null;
    if (stSel) {
      state.serveType = stSel.value;
      render();
      return;
    }
    var atSel = e.target && e.target.closest ? e.target.closest('[data-attack-type]') : null;
    if (atSel) {
      state.attackType = atSel.value;
      render();
    }
  });

  zoomEl.addEventListener('click', function (e) {
    if (e.target === zoomEl || e.target.closest('[data-action="close-zoom"]')) closeZoom();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !zoomEl.hidden) { closeZoom(); return; }
    if (e.key === 'Escape') { clearSelections(); return; }
    if (e.key === 't' || e.key === 'T') {
      state.kind = state.kind === 'serve' ? 'attack' : 'serve';
      state.hidden = [];
      render();
    }
  });

  document.title = 'Trajectoires — ' + D.name;
  render();
})();
`;

/** Petit mode d'emploi livré dans le ZIP. */
export const README_TEXT = [
  'Fiche de trajectoire — consultation hors ligne',
  '',
  'Ouvrez trajectoires.html dans un navigateur (double-clic sur le fichier).',
  'La page est en lecture seule : on peut changer d’équipe, basculer',
  'Services / Attaque, choisir entre les modes Flèches et HeatMap, filtrer',
  'par notations DataVolley (#, +, !, 0, -, /, =) et agrandir un terrain.',
  '',
  'Pour repérer les flèches d’une zone (mode Flèches) : glissez la souris sur',
  'un terrain. Les flèches traversées passent en violet et sont comptées.',
  '',
  'Fichiers :',
  '  trajectoires.html  la page à ouvrir',
  '  trajectoires.css   les styles',
  '  trajectoires.js    la logique du visualiseur',
  '  data.js            les données du match (flèches, équipes, joueurs)',
  '',
  'Aucune connexion internet n’est nécessaire.',
].join('\n');

export function trajectoryZipFiles(match, shots = []) {
  return {
    'trajectoires.html': VIEWER_HTML,
    'trajectoires.css': VIEWER_CSS,
    'trajectoires.js': VIEWER_JS,
    'data.js': renderDataScript(buildTrajectoryData(match, shots)),
    'lisez-moi.txt': README_TEXT,
  };
}

export function trajectoryZipName(match) {
  return `trajectoires-${slugify(match?.name) || 'match'}.zip`;
}

export async function buildTrajectoryZipBlob(match, shots = []) {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const files = trajectoryZipFiles(match, shots);
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export async function downloadTrajectoryZip(match, shots = []) {
  if (typeof document === 'undefined') return false;
  const blob = await buildTrajectoryZipBlob(match, shots);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = trajectoryZipName(match);
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 0);
  return true;
}
