// ============================================================================
// Terrain de trajectoire VERTICAL (format portrait — 9 m de large × 18 m de haut) :
//   • Petits côtés (lignes de fond 9 m) EN HAUT (camp adverse) et EN BAS (camp joueur) ;
//   • Filet horizontal au centre + lignes des 3 m horizontales ;
//   • Zones DataVolley officielles lisibles dans le sens du jeu :
//       - Camp du joueur (en bas, face au filet) : 4 3 2 sous le filet · 7 8 9 · 5 6 1 au fond (service à droite en P1) ;
//       - Camp adverse (en haut, en miroir) : 1 6 5 en haut · 9 8 7 · 2 3 4 au-dessus du filet.
//
// Marquage (coordonnées stockées de façon 100 % compatible en base) :
//   • 1er clic = point de départ · 2e clic = point d'arrivée (ou impact bloc) :
//       - hors des lignes ou dans le filet → '=' automatique (flèche rouge) ;
//       - dans la zone de bloc (attaque, affichée en transparence derrière le filet)
//         → active le tracé d'un 3e point :
//             • 3e point OUT → '#' automatique (bloc-out, flèche verte) ;
//             • 3e point dans le terrain adverse → choix entre '#', '+', '0' ou '/' ;
//             • 3e point dans le camp de l'attaquant → choix entre '+', '0' ou '/' ;
//       - dans le terrain adverse → popup des notations DataVolley (Frappée droite ou Feinte en arc).
// ============================================================================

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { roleColor, roleShort } from '../utils/lineup.js';
import { ZONE_CELLS, xyFrom } from '../utils/courtGeometry.js';
import {
  BLOCK_PREVIEW_COLOR,
  COLOR_BLUE,
  COLOR_GREEN,
  COLOR_RED,
  CORD_PREVIEW_COLOR,
  COURT_ZOOM_MAX,
  COURT_ZOOM_MIN,
  SELECTION_COLOR,
  TRAJECTORY_MARKERS,
  TRAJECTORY_VERTICAL_COURT,
  TRAJECTORY_VERTICAL_VIEWBOX,
  TRAJECTORY_VERTICAL_VIEWBOX_STR,
  attackOriginSide,
  attackStartZoneAt,
  attackStartZoneRects,
  blockReboundOutcome,
  blockZoneRect,
  computeHeatmap,
  countByResult,
  isFeintShot,
  isHoveringNetBand,
  isPointInBlockZone,
  isPointNearBlockZone,
  landingOutcome,
  netCordReboundOutcome,
  normalizeRect,
  panViewBox,
  rectToVerticalView,
  resultColor,
  resultLabel,
  resultMarkerKey,
  resultsForKind,
  selectedShotIndexes,
  selectedShots,
  shotPath,
  svgPointFromEvent,
  toVerticalView,
  verticalShotPath,
  zoomViewBoxAt,
} from '../utils/trajectory.js';
import { Crosshair, Hand, Maximize2, Minimize2, Minus, Play, Plus, RotateCcw, Target, Trash, Undo2, X } from './icons';

const ZONE_KEYS = Object.keys(ZONE_CELLS);
const SIDES = ['left', 'right'];
const DRAG_THRESHOLD = 1.5;

/** Titre écrit sur le terrain selon le type de frappe affiché. */
const KIND_TITLES = {
  serve: 'SERVICES',
  attack: 'ATTAQUE',
  all: 'SERVICES + ATTAQUE',
};

/** Terrain vertical cliquable : rendu à l'identique dans la carte et en version agrandie. */
function CourtSvg({
  markerId,
  kind,
  attackType = 'normal',
  displayMode = 'arrows',
  teams,
  shots,
  start,
  hover,
  blockOutPending,
  regrouping,
  regroupHover,
  readOnly,
  flipped = false,
  customViewBox = null,
  panEnabled = false,
  panMode = false,
  panning = false,
  onZoomWheel,
  onPanStart,
  onPanMove,
  onPanEnd,
  onCourtClick,
  onMove,
  onLeave,
  selection,
  selectedIndexes,
  dragging,
  canSelectShots,
  canClickShots,
  onSelectStart,
  onSelectMove,
  onSelectEnd,
  className,
}) {
  const svgRef = useRef(null);
  const capturedRef = useRef(false);
  const panCapturedRef = useRef(false);
  const activeViewBox = customViewBox || TRAJECTORY_VERTICAL_VIEWBOX;
  const activeViewBoxStr = customViewBox
    ? `${customViewBox.x} ${customViewBox.y} ${customViewBox.w} ${customViewBox.h}`
    : TRAJECTORY_VERTICAL_VIEWBOX_STR;
  const pointOf = (event) => svgPointFromEvent(event.currentTarget, event, 'vertical', flipped, customViewBox);
  const isHeatmap = displayMode === 'heatmap';
  const selectable = Boolean(!isHeatmap && !panMode && canSelectShots && typeof onSelectStart === 'function');
  const selected = useMemo(() => new Set(selectedIndexes || []), [selectedIndexes]);
  const hasSelection = selected.size > 0;

  useEffect(() => {
    const el = svgRef.current;
    if (!el || typeof onZoomWheel !== 'function') return undefined;
    const handleWheel = (event) => {
      event.preventDefault();
      onZoomWheel(el, event);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [onZoomWheel]);

  const heatmap = useMemo(
    () => (isHeatmap ? computeHeatmap(shots) : null),
    [isHeatmap, shots]
  );

  const handleClick = (event) => {
    if (isHeatmap || panMode || !onCourtClick) return;
    const point = pointOf(event);
    if (!point) return;
    const shotEl = event.target?.closest?.('[data-shot-index]');
    const rawIdx = shotEl ? Number(shotEl.getAttribute('data-shot-index')) : -1;
    const hitIdx = Number.isInteger(rawIdx) && rawIdx >= 0 ? rawIdx : null;
    onCourtClick(point, hitIdx, event);
  };

  const handlePointerDown = (event) => {
    if (
      panEnabled &&
      typeof onPanStart === 'function' &&
      (panMode || event.button === 1 || event.button === 2)
    ) {
      event.preventDefault();
      panCapturedRef.current = false;
      if (typeof event.currentTarget.setPointerCapture === 'function') {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
          panCapturedRef.current = true;
        } catch {
          // capture optionnelle
        }
      }
      onPanStart(event.currentTarget, event);
      return;
    }
    if (!selectable) return;
    if (event.button != null && event.button !== 0) return;
    const point = pointOf(event);
    if (!point) return;
    capturedRef.current = false;
    onSelectStart(point, Boolean(event.shiftKey));
  };

  const handleMove = (event) => {
    if (panning && typeof onPanMove === 'function') {
      onPanMove(event.currentTarget, event);
      return;
    }
    if (isHeatmap || panMode) return;
    const trackHover = !readOnly && (Boolean(start) || Boolean(blockOutPending) || kind === 'attack' || kind === 'serve');
    const needPoint = selectable || trackHover || Boolean(regrouping);
    const point = needPoint ? pointOf(event) : null;
    if (!point) return;

    if (selectable && onSelectMove) {
      const startedDrag = onSelectMove(point);
      if (startedDrag && !capturedRef.current && typeof event.currentTarget.setPointerCapture === 'function') {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
          capturedRef.current = true;
        } catch {
          // capture optionnelle
        }
      }
      if (startedDrag || dragging) return;
    }

    if (onMove && (trackHover || regrouping)) {
      onMove(point);
    }
  };

  const handlePointerUp = (event) => {
    if (panning && typeof onPanEnd === 'function') {
      if (panCapturedRef.current && typeof event.currentTarget.releasePointerCapture === 'function' && event.pointerId != null) {
        try {
          event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
          // capture déjà relâchée
        }
      }
      panCapturedRef.current = false;
      onPanEnd();
      return;
    }
    if (!selectable || !onSelectEnd) return;
    if (capturedRef.current && typeof event.currentTarget.releasePointerCapture === 'function' && event.pointerId != null) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // capture déjà relâchée
      }
    }
    capturedRef.current = false;
    onSelectEnd(pointOf(event));
  };

  // Zone transparente derrière le filet :
  //   • en Attaque : ZONE DE BLOC (ambrée) ;
  //   • en Service : BALLE CÂBLÉE (touche le filet puis passe de l'autre côté → 3e point).
  const isServeCordKind = kind === 'serve';
  const canShowBlockZone = !isHeatmap && !readOnly && !regrouping && (kind === 'attack' || kind === 'serve');
  const attackStartZones = useMemo(() => attackStartZoneRects('left'), []);
  const showAttackStartZones = Boolean(
    !isHeatmap && !readOnly && !regrouping && !start && !blockOutPending && kind === 'attack'
  );
  const hoveredStartZone = showAttackStartZones && hover ? attackStartZoneAt(hover, 'left') : null;
  const blockOrigin = blockOutPending
    ? attackOriginSide(blockOutPending.start)
    : attackOriginSide(start);
  const canonicalBlockRect = canShowBlockZone ? blockZoneRect(blockOrigin) : null;
  const blockRect = canonicalBlockRect ? rectToVerticalView(canonicalBlockRect, flipped) : null;
  const hoveringBlock = Boolean(
    canShowBlockZone &&
    !blockOutPending &&
    hover &&
    isPointInBlockZone(hover, start)
  );
  const nearBlockWhileDrawing = Boolean(
    canShowBlockZone &&
    !blockOutPending &&
    start &&
    hover &&
    isPointNearBlockZone(hover, start, 7)
  );
  const showBlockZone = Boolean(
    blockRect && (hoveringBlock || nearBlockWhileDrawing || Boolean(blockOutPending))
  );
  const zoneAccentColor = isServeCordKind ? CORD_PREVIEW_COLOR : BLOCK_PREVIEW_COLOR;

  // Survol du filet pendant le placement du 2e point → retour visuel rouge (=).
  const hoveringNet = Boolean(
    !isHeatmap &&
    !readOnly &&
    !regrouping &&
    !blockOutPending &&
    start &&
    hover &&
    isHoveringNetBand(hover, start, kind)
  );

  // Aperçu du tracé en cours (2e point) : couleur adaptée à l'issue détectée.
  const previewOutcome = start && hover ? landingOutcome(start, hover, kind) : null;
  const previewStroke = previewOutcome
    ? previewOutcome.type === 'auto'
      ? COLOR_RED
      : previewOutcome.type === 'block'
        ? BLOCK_PREVIEW_COLOR
        : previewOutcome.type === 'net_cord'
          ? CORD_PREVIEW_COLOR
          : COLOR_GREEN
    : null;
  const previewMarker = previewOutcome
    ? previewOutcome.type === 'auto'
      ? 'eq'
      : previewOutcome.type === 'block'
        ? 'block'
        : previewOutcome.type === 'net_cord'
          ? 'cord'
          : 'hash'
    : null;

  const vc = TRAJECTORY_VERTICAL_COURT;
  const vvb = TRAJECTORY_VERTICAL_VIEWBOX;
  const vStart = start ? toVerticalView(start, flipped) : null;
  const vHover = hover ? toVerticalView(hover, flipped) : null;
  const vRegroupHover = regroupHover ? toVerticalView(regroupHover, flipped) : null;
  const vSelection = selection ? rectToVerticalView(selection, flipped) : null;

  return (
    <svg
      ref={svgRef}
      viewBox={activeViewBoxStr}
      className={`tj-court-svg tj-court-vertical tj-kind-${kind}${selectable ? ' selectable' : ''}${regrouping ? ' regrouping' : ''}${isHeatmap ? ' heatmap' : ''}${panMode ? ' pan-mode' : ''}${panning ? ' panning' : ''} ${className || ''}`}
      preserveAspectRatio="xMidYMid meet"
      onClick={handleClick}
      onContextMenu={(event) => {
        if (panEnabled) event.preventDefault();
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handleMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => {
        if (onLeave) onLeave();
      }}
      role="img"
      aria-label={`Terrain vertical de trajectoire — ${teams.left} (${flipped ? 'haut' : 'bas'})${teams.right ? ` contre ${teams.right} (${flipped ? 'bas' : 'haut'})` : ''}`}
      data-zoom-vb={customViewBox ? `${activeViewBox.w}` : undefined}
    >
      <defs>
        {TRAJECTORY_MARKERS.map((m) => (
          <marker
            key={m.key}
            id={`${markerId}-${m.key}`}
            viewBox="0 0 8 8"
            refX="6.6"
            refY="4"
            markerWidth="4"
            markerHeight="4"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 8 4 L 0 8 z" fill={m.color} />
          </marker>
        ))}

        {/* Pointe violette des flèches sélectionnées. */}
        <marker
          id={`${markerId}-selection`}
          viewBox="0 0 8 8"
          refX="6.6"
          refY="4"
          markerWidth="4"
          markerHeight="4"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 8 4 L 0 8 z" fill={SELECTION_COLOR} />
        </marker>

        {isHeatmap && (
          <filter id={`${markerId}-heatblur`} x="-15%" y="-15%" width="130%" height="130%">
            <feGaussianBlur stdDeviation="2.6" />
          </filter>
        )}
      </defs>

      {/* Zone libre autour du terrain : permet de placer le service derrière la ligne de fond et les balles OUT. */}
      <rect
        className="tj-court-free"
        x={vvb.x}
        y={vvb.y}
        width={vvb.w}
        height={vvb.h}
        rx="4"
      />

      {/* Fond du terrain vertical : 9 m de large × 18 m de haut */}
      <rect
        className="tj-court-field"
        x={vc.x}
        y={vc.y}
        width={vc.w}
        height={vc.h}
        stroke="none"
      />

      {/* Légère distinction visuelle du camp de l'équipe suivie */}
      <rect
        className="tj-court-home-half"
        x={vc.x}
        y={flipped ? vc.top : vc.netY}
        width={vc.w}
        height={vc.h / 2}
        fill="rgba(255, 255, 255, 0.025)"
        pointerEvents="none"
      />

      {/* Couche thermique (mode HeatMap uniquement), dessinée sous les lignes du terrain */}
      {isHeatmap && heatmap && heatmap.cells.length > 0 && (
        <g className="tj-heatmap-layer" filter={`url(#${markerId}-heatblur)`} pointerEvents="none">
          {heatmap.cells.map((cell, idx) => {
            const vCell = rectToVerticalView(cell, flipped);
            return (
              <rect
                key={`hm-${idx}`}
                x={vCell.x}
                y={vCell.y}
                width={vCell.w}
                height={vCell.h}
                fill={cell.color}
                fillOpacity={cell.opacity}
              />
            );
          })}
        </g>
      )}

      {/* Grilles discrètes des 9 zones par camp (repères visuels subtils) */}
      <g opacity="0.12" stroke="var(--text-primary)" strokeWidth="0.4" strokeDasharray="1.6 2.2" pointerEvents="none">
        <line x1={vc.left + 30} y1={vc.top} x2={vc.left + 30} y2={vc.bottom} />
        <line x1={vc.left + 60} y1={vc.top} x2={vc.left + 60} y2={vc.bottom} />
        <line x1={vc.left} y1={vc.top + 30} x2={vc.right} y2={vc.top + 30} />
        <line x1={vc.left} y1={vc.bottom - 30} x2={vc.right} y2={vc.bottom - 30} />
      </g>

      {/* Contour du terrain (9 m × 18 m) et lignes des 3 m horizontales */}
      <rect
        x={vc.x}
        y={vc.y}
        width={vc.w}
        height={vc.h}
        fill="none"
        stroke="var(--text-primary)"
        strokeWidth="1.25"
        pointerEvents="none"
      />
      {/* Ligne des 3 m camp adverse (en haut du filet) */}
      <line
        x1={vc.left}
        y1={vc.netY - vc.attack}
        x2={vc.right}
        y2={vc.netY - vc.attack}
        stroke="var(--text-primary)"
        strokeWidth="0.85"
        opacity="0.82"
        pointerEvents="none"
      />
      {/* Ligne des 3 m camp suivi (en bas du filet) */}
      <line
        x1={vc.left}
        y1={vc.netY + vc.attack}
        x2={vc.right}
        y2={vc.netY + vc.attack}
        stroke="var(--text-primary)"
        strokeWidth="0.85"
        opacity="0.82"
        pointerEvents="none"
      />

      {/* Zone de service derrière la ligne de fond P1 */}
      {kind !== 'attack' && (
        <line
          x1={flipped ? vc.left : vc.right}
          y1={flipped ? vc.top : vc.bottom}
          x2={flipped ? vc.left : vc.right}
          y2={flipped ? vc.top - 4.5 : vc.bottom + 4.5}
          stroke="var(--text-muted)"
          strokeWidth="0.6"
          opacity="0.55"
          pointerEvents="none"
        />
      )}

      {/* Filet HORIZONTAL au centre (+ poteaux latéraux & surbrillance rouge quand le 2e point vise le filet) */}
      <rect
        x={vc.left - 4}
        y={vc.netY - (hoveringNet ? 1.9 : 0.9)}
        width={vc.w + 8}
        height={hoveringNet ? 3.8 : 1.8}
        fill={hoveringNet ? COLOR_RED : 'var(--accent)'}
        opacity={hoveringNet ? 0.48 : 0.32}
        rx="0.8"
        pointerEvents="none"
      />
      <line
        x1={vc.left - 3.5}
        y1={vc.netY}
        x2={vc.right + 3.5}
        y2={vc.netY}
        stroke={hoveringNet ? COLOR_RED : 'var(--text-primary)'}
        strokeWidth={hoveringNet ? 1.4 : 0.85}
        opacity={hoveringNet ? 0.98 : 0.85}
        pointerEvents="none"
      />
      <circle cx={vc.left - 3.5} cy={vc.netY} r="1.4" fill={hoveringNet ? COLOR_RED : 'var(--accent)'} opacity="0.85" pointerEvents="none" />
      <circle cx={vc.right + 3.5} cy={vc.netY} r="1.4" fill={hoveringNet ? COLOR_RED : 'var(--accent)'} opacity="0.85" pointerEvents="none" />

      {hoveringNet && (
        <text
          x={vc.left + vc.w / 2}
          y={vc.netY - 3.4}
          textAnchor="middle"
          fontSize="4.2"
          fontWeight="800"
          fill={COLOR_RED}
          pointerEvents="none"
        >
          FILET (=)
        </text>
      )}

      {/* Zone horizontale transparente derrière le filet : ZONE DE BLOC (attaque) ou BALLE CÂBLÉE (service) */}
      {showBlockZone && blockRect && (
        <g className="tj-block-zone" pointerEvents="none">
          <rect
            x={blockRect.x}
            y={blockRect.y}
            width={blockRect.w}
            height={blockRect.h}
            fill={
              isServeCordKind
                ? hoveringBlock
                  ? 'rgba(56, 189, 248, 0.28)'
                  : 'rgba(56, 189, 248, 0.13)'
                : hoveringBlock
                  ? 'rgba(245, 158, 11, 0.30)'
                  : 'rgba(245, 158, 11, 0.14)'
            }
            stroke={zoneAccentColor}
            strokeWidth={hoveringBlock ? 0.9 : 0.6}
            strokeDasharray={hoveringBlock ? undefined : '2.4 1.8'}
          />
          <text
            x={blockRect.x + blockRect.w / 2}
            y={blockRect.y + blockRect.h / 2 + 0.4}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="4.3"
            fontWeight="800"
            letterSpacing="1.4"
            fill={isServeCordKind ? '#bae6fd' : '#fde68a'}
            opacity={hoveringBlock ? 0.96 : 0.72}
          >
            {isServeCordKind ? 'BALLE CÂBLÉE' : 'ZONE DE BLOC'}
          </text>
        </g>
      )}

      {/* Points d'impact précis en mode HeatMap */}
      {isHeatmap && heatmap && heatmap.points.map((pt, idx) => {
        const vPt = toVerticalView(pt, flipped);
        if (!vPt) return null;
        return (
          <circle
            key={`hmp-${idx}`}
            cx={vPt.x}
            cy={vPt.y}
            r="1.15"
            fill="#ffffff"
            fillOpacity="0.84"
            stroke="rgba(15, 15, 18, 0.76)"
            strokeWidth="0.35"
            pointerEvents="none"
          />
        );
      })}

      {/* Numérotation des zones (filigrane) ou badges % par zone en mode HeatMap */}
      {SIDES.map((side) =>
        ZONE_KEYS.map((zone) => {
          if (showAttackStartZones && !isHeatmap && side === 'left') return null;
          const [depth, width] = ZONE_CELLS[zone];
          const p = toVerticalView(xyFrom(depth, width, side), flipped);
          if (!p) return null;
          const hitCount = isHeatmap && heatmap ? (heatmap.zoneCounts[side]?.[zone] || 0) : 0;
          if (isHeatmap && hitCount > 0 && heatmap.total > 0) {
            const pct = Math.round((hitCount / heatmap.total) * 100);
            return (
              <g key={`${side}-${zone}`} pointerEvents="none">
                <title>{`Zone ${zone} : ${hitCount} impact${hitCount > 1 ? 's' : ''} (${pct} %)`}</title>
                <rect
                  x={p.x - 8.5}
                  y={p.y - 4.2}
                  width="17"
                  height="8.4"
                  rx="2.4"
                  fill="rgba(15, 15, 18, 0.78)"
                  stroke="rgba(255, 255, 255, 0.28)"
                  strokeWidth="0.35"
                />
                <text
                  x={p.x}
                  y={p.y + 1.4}
                  textAnchor="middle"
                  fontSize="4.1"
                  fontWeight="800"
                  fill="#ffffff"
                >
                  {pct}%
                </text>
              </g>
            );
          }
          return (
            <text
              key={`${side}-${zone}`}
              x={p.x}
              y={p.y + 1.4}
              textAnchor="middle"
              fontSize="3.8"
              fontWeight="700"
              fill="var(--text-muted)"
              opacity={side === 'left' ? '0.42' : '0.30'}
              pointerEvents="none"
            >
              {zone}
            </text>
          );
        })
      )}

      {/* 7 zones transparentes de départ d'attaque (aimantation automatique au 1er clic) */}
      {showAttackStartZones && (
        <g className="tj-attack-start-zones" pointerEvents="none">
          {attackStartZones.map((z) => {
            const vRect = rectToVerticalView(z.rect, flipped);
            const vSnap = toVerticalView(z.snap, flipped);
            const vLbl = toVerticalView(z.labelPos, flipped);
            if (!vRect || !vSnap || !vLbl) return null;
            const isHovered = hoveredStartZone?.id === z.id;
            const courtHovered = Boolean(hover);
            const fill = isHovered
              ? 'rgba(200, 150, 92, 0.30)'
              : courtHovered
                ? 'rgba(200, 150, 92, 0.12)'
                : 'rgba(200, 150, 92, 0.06)';
            const stroke = isHovered ? '#f5b971' : '#c8965c';
            const strokeOpacity = isHovered ? 0.98 : courtHovered ? 0.72 : 0.45;
            const textColor = isHovered ? '#fef3c7' : '#f3d5a5';
            const textOpacity = isHovered ? 0.98 : courtHovered ? 0.8 : 0.56;
            const isMultiLine = z.lines.length > 1;
            const fontSize = z.lines[0].length <= 2 ? 5.2 : 3.4;
            return (
              <g key={z.id} data-start-zone={z.id}>
                <rect
                  x={vRect.x}
                  y={vRect.y}
                  width={vRect.w}
                  height={vRect.h}
                  fill={fill}
                  stroke={stroke}
                  strokeOpacity={strokeOpacity}
                  strokeWidth={isHovered ? 0.9 : 0.5}
                  strokeDasharray={isHovered ? undefined : '2.2 1.6'}
                />
                <circle
                  cx={vSnap.x}
                  cy={vSnap.y}
                  r={isHovered ? 1.5 : 1.05}
                  fill={stroke}
                  fillOpacity={isHovered ? 0.95 : courtHovered ? 0.65 : 0.38}
                />
                <text
                  x={vLbl.x}
                  y={isMultiLine ? vLbl.y - 1.7 : vLbl.y + (fontSize * 0.35)}
                  textAnchor="middle"
                  fontSize={fontSize}
                  fontWeight="800"
                  letterSpacing="0.3"
                  fill={textColor}
                  opacity={textOpacity}
                >
                  {isMultiLine
                    ? z.lines.map((line, li) => (
                        <tspan key={line} x={vLbl.x} dy={li === 0 ? 0 : 4.1}>
                          {line}
                        </tspan>
                      ))
                    : z.lines[0]}
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* En-tête du terrain (en haut) : type de frappe à gauche · camp adverse en haut à droite */}
      <text
        className="tj-court-kind"
        x={vc.left}
        y={vc.top - 13}
        fontSize="4.4"
        fontWeight="800"
        pointerEvents="none"
      >
        {KIND_TITLES[kind] || 'ATTAQUE'}
        {isHeatmap ? ' · HEATMAP' : ''}
      </text>

      {/* Nom de l'équipe en haut */}
      <text
        x={vc.left + vc.w / 2}
        y={vc.top - 5.5}
        textAnchor="middle"
        fontSize={flipped ? '5' : '4.7'}
        fontWeight="800"
        fill={flipped ? 'var(--text-primary)' : 'var(--text-muted)'}
        pointerEvents="none"
      >
        {flipped ? `▼ ${teams.left}` : (teams.right || 'Adversaire')}
      </text>

      {/* Nom de l'équipe en bas */}
      <text
        x={vc.left + vc.w / 2}
        y={vc.bottom + 10.5}
        textAnchor="middle"
        fontSize={flipped ? '4.7' : '5'}
        fontWeight="800"
        fill={flipped ? 'var(--text-muted)' : 'var(--text-primary)'}
        pointerEvents="none"
      >
        {flipped ? (teams.right || 'Adversaire') : `▲ ${teams.left}`}
      </text>

      {/* Flèches (mode Flèches uniquement) */}
      {!isHeatmap && shots.map((shot, index) => {
        const shotKind = shot.kind || (kind === 'serve' ? 'serve' : 'attack');
        const color = resultColor(shot.result, shotKind);
        const mKey = resultMarkerKey(shot.result, shotKind);
        const vS = toVerticalView(shot.start, flipped);
        const vE = toVerticalView(shot.end, flipped);
        const vV = shot.via ? toVerticalView(shot.via, flipped) : null;
        if (!vS || !vE) return null;
        const isFeint = isFeintShot({ ...shot, kind: shotKind });
        const path = verticalShotPath(shot.start, shot.end, shot.result, shot.via, flipped, isFeint);
        const isSelected = selected.has(index);
        const strokeColor = isSelected ? SELECTION_COLOR : color;
        const isFloatServe = shotKind === 'serve' && shot.serve_type === 'float';
        const shotTypeTitle = shotKind === 'serve'
          ? (isFloatServe ? ' (Flottant)' : ' (Smashé)')
          : (isFeint ? ' (Feinte)' : '');
        return (
          <g
            key={shot.id ?? `${shot.result}-${index}`}
            data-shot-index={index}
            className={`${isSelected ? 'tj-shot selected' : 'tj-shot'}${canClickShots ? ' clickable' : ''}`}
            opacity={hasSelection && !isSelected ? 0.22 : 1}
          >
            <title>{`${resultLabel(shot.result, shotKind)}${shotTypeTitle}`}</title>
            {canSelectShots && (
              <path
                className="tj-shot-hit"
                d={path.d}
                fill="none"
                stroke="transparent"
                strokeWidth="7"
                strokeLinecap="round"
              />
            )}
            {isSelected && (
              <path
                d={path.d}
                fill="none"
                stroke={SELECTION_COLOR}
                strokeWidth="4.6"
                strokeLinecap="round"
                opacity={regrouping && vRegroupHover ? 0.18 : 0.4}
              />
            )}
            <path
              d={path.d}
              fill="none"
              stroke={strokeColor}
              strokeWidth={isSelected ? 2.4 : 1.55}
              strokeDasharray={isFloatServe ? '3.2 2.4' : undefined}
              strokeLinecap="round"
              opacity={isSelected && regrouping && vRegroupHover ? 0.35 : 1}
              markerEnd={isSelected ? `url(#${markerId}-selection)` : `url(#${markerId}-${mKey})`}
            />
            <circle
              cx={vS.x}
              cy={vS.y}
              r={isSelected ? 1.9 : 1.5}
              fill={strokeColor}
              fillOpacity={isSelected && regrouping && vRegroupHover ? 0.35 : 0.85}
            />
            {vV && (
              <circle cx={vV.x} cy={vV.y} r={isSelected ? 1.7 : 1.3} fill={strokeColor} />
            )}
            <circle cx={vE.x} cy={vE.y} r={isSelected ? 1.5 : 1.1} fill={strokeColor} />
          </g>
        );
      })}

      {/* Cible d'aimantation de la zone de départ survolée (au-dessus des flèches) */}
      {showAttackStartZones && hoveredStartZone && (() => {
        const vSnap = toVerticalView(hoveredStartZone.snap, flipped);
        if (!vSnap) return null;
        return (
          <g className="tj-start-snap-target" pointerEvents="none">
            <circle cx={vSnap.x} cy={vSnap.y} r="3.4" fill="rgba(245, 185, 113, 0.24)" stroke="#f5b971" strokeWidth="0.7" />
            <circle cx={vSnap.x} cy={vSnap.y} r="1.9" fill="var(--accent)" stroke="#151311" strokeWidth="0.45" />
          </g>
        );
      })()}

      {/* Aperçu en direct du regroupement */}
      {!isHeatmap && regrouping && regroupHover && vRegroupHover && hasSelection && (
        <g className="tj-regroup-preview" pointerEvents="none">
          {selectedIndexes.map((idx) => {
            const shot = shots[idx];
            if (!shot) return null;
            const shotKind = shot.kind || (kind === 'serve' ? 'serve' : 'attack');
            const mKey = resultMarkerKey(shot.result, shotKind);
            const isFeint = isFeintShot({ ...shot, kind: shotKind });
            const previewPath = verticalShotPath(regroupHover, shot.end, shot.result, shot.via, flipped, isFeint);
            return (
              <path
                key={`rg-${idx}`}
                d={previewPath.d}
                fill="none"
                stroke={resultColor(shot.result, shotKind)}
                strokeWidth="1.8"
                strokeDasharray="3.5 2.2"
                strokeLinecap="round"
                markerEnd={`url(#${markerId}-${mKey})`}
                opacity="0.92"
              />
            );
          })}
          <circle
            cx={vRegroupHover.x}
            cy={vRegroupHover.y}
            r="3.6"
            fill="none"
            stroke={SELECTION_COLOR}
            strokeWidth="0.9"
          />
          <circle
            cx={vRegroupHover.x}
            cy={vRegroupHover.y}
            r="1.9"
            fill="var(--accent)"
            stroke="#151311"
            strokeWidth="0.45"
          />
        </g>
      )}

      {/* Zone de sélection en cours */}
      {!isHeatmap && !regrouping && vSelection && (vSelection.w > 0 || vSelection.h > 0) && (
        <rect
          className="tj-sel-rect"
          x={vSelection.x}
          y={vSelection.y}
          width={vSelection.w}
          height={vSelection.h}
        />
      )}

      {/* Tracé en cours (2e point) : départ posé, aperçu jusqu'au curseur */}
      {!isHeatmap && vStart && (
        <g pointerEvents="none">
          <circle cx={vStart.x} cy={vStart.y} r="2.2" fill="var(--accent)" stroke="#151311" strokeWidth="0.45" />
          {vHover && previewStroke && (() => {
            const previewIsFeint = kind === 'attack' && attackType === 'feinte' && previewOutcome?.type !== 'block';
            const previewPath = verticalShotPath(start, hover, '#', null, flipped, previewIsFeint);
            return (
              <>
                <path
                  d={previewPath.d}
                  fill="none"
                  stroke={previewStroke}
                  strokeWidth="1.4"
                  strokeDasharray="4 3"
                  markerEnd={previewMarker ? `url(#${markerId}-${previewMarker})` : undefined}
                  opacity="0.94"
                />
                {(previewOutcome?.type === 'block' || previewOutcome?.type === 'net_cord') && (
                  <circle
                    cx={vHover.x}
                    cy={vHover.y}
                    r="2.6"
                    fill={previewOutcome.type === 'net_cord' ? 'rgba(56, 189, 248, 0.28)' : 'rgba(245, 158, 11, 0.28)'}
                    stroke={zoneAccentColor}
                    strokeWidth="0.7"
                  />
                )}
              </>
            );
          })()}
        </g>
      )}

      {/* 3e point après touche au bloc (Attaque) ou balle câblée au filet (Service) */}
      {!isHeatmap && blockOutPending && (() => {
        const vBoStart = toVerticalView(blockOutPending.start, flipped);
        const vBoVia = toVerticalView(blockOutPending.via, flipped);
        if (!vBoStart || !vBoVia) return null;
        const isCordPending = blockOutPending.kind === 'serve';
        if (isCordPending) {
          const cordRebound = hover ? netCordReboundOutcome(hover, blockOutPending.start) : null;
          const isFault = cordRebound?.type === 'auto';
          const pendingColor = isFault ? COLOR_RED : cordRebound ? COLOR_GREEN : CORD_PREVIEW_COLOR;
          const pendingMarker = isFault ? 'eq' : cordRebound ? 'hash' : 'cord';
          const isFloatPending = blockOutPending.serve_type === 'float';
          return (
            <g pointerEvents="none">
              <path
                d={shotPath(vBoStart, vBoVia, '#').d}
                fill="none"
                stroke={pendingColor}
                strokeWidth="1.6"
                strokeDasharray={isFloatPending ? '3.2 2.4' : undefined}
                strokeLinecap="round"
              />
              <circle cx={vBoStart.x} cy={vBoStart.y} r="1.6" fill={pendingColor} />
              <circle
                cx={vBoVia.x}
                cy={vBoVia.y}
                r="2.2"
                fill={CORD_PREVIEW_COLOR}
                stroke="#151311"
                strokeWidth="0.45"
              />
              {vHover && (
                <>
                  <path
                    d={shotPath(vBoVia, vHover, '#').d}
                    fill="none"
                    stroke={pendingColor}
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                    markerEnd={`url(#${markerId}-${pendingMarker})`}
                    opacity="0.95"
                  />
                  <text
                    x={vHover.x}
                    y={vHover.y - 3.4}
                    textAnchor="middle"
                    fontSize="4.1"
                    fontWeight="800"
                    fill={pendingColor}
                  >
                    {isFault ? '= (Faute)' : 'Choisir notation'}
                  </text>
                </>
              )}
            </g>
          );
        }

        const rebound = hover ? blockReboundOutcome(hover, blockOutPending.start) : null;
        const isOutWin = rebound?.type === 'auto';
        const isOppCourt = Boolean(rebound?.inOpponentCourt);
        const pendingColor = isOutWin ? COLOR_GREEN : rebound ? COLOR_BLUE : BLOCK_PREVIEW_COLOR;
        const pendingMarker = isOutWin ? 'hash' : rebound ? 'plus' : 'block';
        return (
          <g pointerEvents="none">
            <path
              d={shotPath(vBoStart, vBoVia, '#').d}
              fill="none"
              stroke={pendingColor}
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <circle cx={vBoStart.x} cy={vBoStart.y} r="1.6" fill={pendingColor} />
            <circle
              cx={vBoVia.x}
              cy={vBoVia.y}
              r="2.2"
              fill={BLOCK_PREVIEW_COLOR}
              stroke="#151311"
              strokeWidth="0.45"
            />
            {vHover && (
              <>
                <path
                  d={shotPath(vBoVia, vHover, '#').d}
                  fill="none"
                  stroke={pendingColor}
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                  markerEnd={`url(#${markerId}-${pendingMarker})`}
                  opacity="0.95"
                />
                <text
                  x={vHover.x}
                  y={vHover.y - 3.4}
                  textAnchor="middle"
                  fontSize="4.4"
                  fontWeight="800"
                  fill={pendingColor}
                >
                  {isOutWin ? '# (Bloc-out)' : isOppCourt ? '# / + / 0 / /' : '+ / 0 / /'}
                </text>
              </>
            )}
          </g>
        );
      })()}
    </svg>
  );
}

/**
 * Carte d'un joueur : en-tête compact (n°, nom, poste, total, actions), terrain vertical,
 * et barre d'état / compteurs DataVolley optimisée pour le format portrait.
 */
export default function TrajectoryCourt({
  player,
  shots = [],
  kind,
  attackType = 'normal',
  displayMode = 'arrows',
  teams,
  onComplete,
  blockOutPending = null,
  onCompleteBlockOut,
  onCancelBlockOut,
  onRemoveLast,
  onRegroup,
  onDeleteShots,
  onChangeServeType,
  onChangeAttackType,
  onWatchVideos,
  readOnly = false,
  flipped = false,
}) {
  const uid = String(useId() || 'tj').replace(/[^a-zA-Z0-9]/g, '');
  const markerId = `tjm-${uid}`;
  const [start, setStart] = useState(null);
  const [startZoneName, setStartZoneName] = useState(null);
  const [hover, setHover] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [zoomVb, setZoomVb] = useState(TRAJECTORY_VERTICAL_VIEWBOX);
  const [panMode, setPanMode] = useState(false);
  const [panning, setPanning] = useState(false);
  const [selection, setSelection] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [regrouping, setRegrouping] = useState(false);
  const [regroupHover, setRegroupHover] = useState(null);

  const dragStateRef = useRef(null);
  const panStateRef = useRef(null);
  const suppressNextClickRef = useRef(false);

  const resetZoom = useCallback(() => {
    setZoomScale(1);
    setZoomVb(TRAJECTORY_VERTICAL_VIEWBOX);
    setPanMode(false);
    setPanning(false);
    panStateRef.current = null;
  }, []);

  useEffect(() => {
    if (!expanded) resetZoom();
  }, [expanded, resetZoom]);

  const applyZoom = useCallback((nextScale, anchor = null) => {
    const clamped = Math.max(COURT_ZOOM_MIN, Math.min(COURT_ZOOM_MAX, Math.round(nextScale * 100) / 100));
    setZoomScale(clamped);
    setZoomVb((prev) => zoomViewBoxAt(prev, clamped, anchor));
    if (clamped <= 1.001) {
      setPanMode(false);
      setPanning(false);
      panStateRef.current = null;
    }
  }, []);

  const handleZoomWheel = useCallback(
    (svgEl, event) => {
      if (!svgEl || !event) return;
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const vb = zoomVb;
      const fitScale = Math.min(rect.width / vb.w, rect.height / vb.h);
      const rw = vb.w * fitScale;
      const rh = vb.h * fitScale;
      const ox = rect.left + (rect.width - rw) / 2;
      const oy = rect.top + (rect.height - rh) / 2;
      const anchor = {
        x: vb.x + ((event.clientX - ox) / (rw || 1)) * vb.w,
        y: vb.y + ((event.clientY - oy) / (rh || 1)) * vb.h,
      };
      const factor = event.deltaY < 0 ? 1.2 : 1 / 1.2;
      applyZoom(zoomScale * factor, anchor);
    },
    [zoomVb, zoomScale, applyZoom]
  );

  const handlePanStart = useCallback((svgEl, event) => {
    panStateRef.current = {
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
    };
    setPanning(true);
  }, []);

  const handlePanMove = useCallback(
    (svgEl, event) => {
      const st = panStateRef.current;
      if (!st || !svgEl) return;
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dxPx = event.clientX - st.lastX;
      const dyPx = event.clientY - st.lastY;
      if (Math.abs(dxPx) > 1 || Math.abs(dyPx) > 1) st.moved = true;
      st.lastX = event.clientX;
      st.lastY = event.clientY;
      setZoomVb((prev) => {
        const fitScale = Math.min(rect.width / prev.w, rect.height / prev.h);
        const dxSvg = -dxPx / (fitScale || 1);
        const dySvg = -dyPx / (fitScale || 1);
        return panViewBox(prev, dxSvg, dySvg);
      });
    },
    []
  );

  const handlePanEnd = useCallback(() => {
    if (panStateRef.current?.moved) {
      suppressNextClickRef.current = true;
    }
    panStateRef.current = null;
    setPanning(false);
  }, []);

  const isHeatmap = displayMode === 'heatmap';
  const canRegroup = !isHeatmap && typeof onRegroup === 'function';
  const canDelete = !isHeatmap && typeof onDeleteShots === 'function';
  const canChangeServeType = !isHeatmap && typeof onChangeServeType === 'function';
  const canChangeAttackType = !isHeatmap && typeof onChangeAttackType === 'function';

  const selectedIndexes = useMemo(
    () => selectedIds.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < shots.length),
    [selectedIds, shots.length]
  );

  const selectedServeShots = useMemo(
    () => selectedIndexes.map((idx) => shots[idx]).filter((s) => s && (s.kind || kind) === 'serve'),
    [selectedIndexes, shots, kind]
  );
  const allSelectedSmashed =
    selectedServeShots.length > 0 && selectedServeShots.every((s) => s.serve_type !== 'float');
  const allSelectedFloat =
    selectedServeShots.length > 0 && selectedServeShots.every((s) => s.serve_type === 'float');

  const selectedAttackShots = useMemo(
    () => selectedIndexes.map((idx) => shots[idx]).filter((s) => s && (s.kind || kind) === 'attack' && !s.via),
    [selectedIndexes, shots, kind]
  );
  const allSelectedNormalAttack =
    selectedAttackShots.length > 0 && selectedAttackShots.every((s) => !isFeintShot({ ...s, kind: 'attack' }));
  const allSelectedFeintAttack =
    selectedAttackShots.length > 0 && selectedAttackShots.every((s) => isFeintShot({ ...s, kind: 'attack' }));

  const clearSelection = useCallback(() => {
    setSelection(null);
    setSelectedIds([]);
    setDragging(false);
    setRegrouping(false);
    setRegroupHover(null);
    dragStateRef.current = null;
  }, []);

  const cancelRegroup = useCallback(() => {
    setRegrouping(false);
    setRegroupHover(null);
  }, []);

  const startRegroup = useCallback(() => {
    if (!canRegroup || selectedIndexes.length === 0) return;
    setStart(null);
    setStartZoneName(null);
    setHover(null);
    setSelection(null);
    setRegroupHover(null);
    setRegrouping(true);
  }, [canRegroup, selectedIndexes.length]);

  const deleteSelected = useCallback(() => {
    if (!canDelete || selectedIndexes.length === 0) return;
    const targets = selectedIndexes.map((idx) => shots[idx]).filter(Boolean);
    clearSelection();
    if (targets.length > 0) {
      onDeleteShots(targets);
    }
  }, [canDelete, selectedIndexes, shots, clearSelection, onDeleteShots]);

  useEffect(() => {
    setStart(null);
    setStartZoneName(null);
    setHover(null);
    clearSelection();
  }, [kind, player?.number, displayMode, clearSelection]);

  useEffect(() => {
    if (regrouping && selectedIndexes.length === 0) {
      setRegrouping(false);
      setRegroupHover(null);
    }
  }, [regrouping, selectedIndexes.length]);

  useEffect(() => {
    if (!start && !regrouping && !blockOutPending && selectedIndexes.length === 0 && !selection) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') {
        if (blockOutPending) {
          setHover(null);
          if (typeof onCancelBlockOut === 'function') onCancelBlockOut();
          return;
        }
        if (start) {
          setStart(null);
          setStartZoneName(null);
          setHover(null);
          return;
        }
        if (regrouping) {
          cancelRegroup();
          return;
        }
        clearSelection();
        return;
      }
      if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        canDelete &&
        !start &&
        !regrouping &&
        !blockOutPending &&
        selectedIndexes.length > 0
      ) {
        const tag = event.target?.tagName;
        const inField =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          Boolean(event.target?.isContentEditable);
        if (!inField) {
          event.preventDefault();
          deleteSelected();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [start, regrouping, blockOutPending, selectedIndexes.length, selection, canDelete, onCancelBlockOut, cancelRegroup, clearSelection, deleteSelected]);

  const startSelection = (point, shiftKey = false) => {
    dragStateRef.current = {
      from: point,
      baseIds: shiftKey ? selectedIndexes : [],
      active: false,
    };
  };

  const moveSelection = (point) => {
    const st = dragStateRef.current;
    if (!st || !point) return false;
    const rect = normalizeRect(st.from, point);
    if (!st.active) {
      if (rect.w < DRAG_THRESHOLD && rect.h < DRAG_THRESHOLD) return false;
      st.active = true;
      setDragging(true);
    }
    setSelection(rect);
    const hits = selectedShotIndexes(shots, rect);
    const merged = st.baseIds.length > 0 ? [...new Set([...st.baseIds, ...hits])] : hits;
    setSelectedIds(merged);
    return true;
  };

  const endSelection = (point) => {
    const st = dragStateRef.current;
    dragStateRef.current = null;
    if (!st) return;
    if (!st.active) {
      setDragging(false);
      return;
    }
    setDragging(false);
    suppressNextClickRef.current = true;
    if (!point) return;
    const rect = normalizeRect(st.from, point);
    const hits = selectedShotIndexes(shots, rect);
    const merged = st.baseIds.length > 0 ? [...new Set([...st.baseIds, ...hits])] : hits;
    setSelectedIds(merged);
    setSelection(merged.length > 0 ? rect : null);
  };

  const handlePick = (point) => {
    if (readOnly || typeof onComplete !== 'function') return;
    if (!start) {
      const zoneHit = kind === 'attack' ? attackStartZoneAt(point, 'left') : null;
      setStart(zoneHit ? { ...zoneHit.snap } : point);
      setStartZoneName(zoneHit ? zoneHit.label : null);
      setHover(null);
      return;
    }
    const from = start;
    const outcome = landingOutcome(from, point, kind);
    setStart(null);
    setStartZoneName(null);
    setHover(null);
    onComplete(from, point, outcome);
  };

  const handleCourtMove = (point) => {
    if (regrouping) {
      setRegroupHover(point);
      return;
    }
    if (!readOnly && (start || blockOutPending || kind === 'attack' || kind === 'serve')) {
      setHover(point);
    }
  };

  const handleCourtLeave = () => {
    if (!start && !blockOutPending) {
      setHover(null);
    }
  };

  const toggleShotIndex = (hitIdx) => {
    setSelection(null);
    setSelectedIds((prev) =>
      prev.includes(hitIdx) ? prev.filter((idx) => idx !== hitIdx) : [...prev, hitIdx]
    );
  };

  const handleCourtClick = (point, hitIdx) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }

    // 0. 3e point après touche au bloc (OUT → # vert, dans le terrain → popup +, 0 ou /).
    if (!readOnly && blockOutPending && typeof onCompleteBlockOut === 'function') {
      setHover(null);
      onCompleteBlockOut(point);
      return;
    }

    // 1. Validation du point de départ commun après clic sur « Regrouper ».
    if (regrouping) {
      const targets = selectedIndexes.map((idx) => shots[idx]).filter(Boolean);
      clearSelection();
      if (targets.length > 0 && typeof onRegroup === 'function') {
        onRegroup(targets, point);
      }
      return;
    }

    // 2. Mode consultation : clic sur une flèche = bascule sa sélection, clic à vide = efface.
    if (readOnly) {
      if (hitIdx !== null) {
        toggleShotIndex(hitIdx);
      } else if (selectedIndexes.length > 0 || selection) {
        clearSelection();
      }
      return;
    }

    // 3. Mode annotation : clic dans une zone de départ d'attaque transparente
    //    (hors sélection active) démarre directement la nouvelle flèche aimantée,
    //    même si plusieurs flèches partent déjà du même point.
    if (!start && kind === 'attack' && selectedIndexes.length === 0 && attackStartZoneAt(point, 'left')) {
      handlePick(point);
      return;
    }

    // 3b. Mode annotation : clic direct sur une flèche (hors tracé en cours) = sélection/désélection.
    if (!start && hitIdx !== null) {
      toggleShotIndex(hitIdx);
      return;
    }
    if (!start && selectedIndexes.length > 0) {
      clearSelection();
      return;
    }

    // 4. Tracé normal d'une nouvelle flèche.
    handlePick(point);
  };

  const countedShots = useMemo(
    () => (isHeatmap ? shots : selectedShots(shots, selectedIndexes)),
    [isHeatmap, shots, selectedIndexes]
  );
  const counts = countByResult(countedShots);
  const kindResults = useMemo(() => resultsForKind(kind), [kind]);
  const activeResultChips = useMemo(
    () => kindResults.filter((r) => counts[r.id] > 0),
    [kindResults, counts]
  );

  const canSelectShots = !isHeatmap && shots.length > 0 && !start && !regrouping && !blockOutPending;
  const canClickShots = canSelectShots;

  const courtProps = {
    attackType,
    displayMode,
    teams,
    shots,
    start: readOnly ? null : start,
    hover: readOnly ? null : hover,
    blockOutPending: readOnly ? null : blockOutPending,
    regrouping,
    regroupHover,
    readOnly,
    flipped,
    selection,
    selectedIndexes,
    dragging,
    canSelectShots,
    canClickShots,
    onCourtClick: handleCourtClick,
    onMove: handleCourtMove,
    onLeave: handleCourtLeave,
    onSelectStart: startSelection,
    onSelectMove: moveSelection,
    onSelectEnd: endSelection,
  };
  const playerName = player?.name || `N°${player?.number}`;
  const successPct = shots.length > 0 ? Math.round(((countByResult(shots)['#'] || 0) / shots.length) * 100) : null;

  const renderStatsBar = (isModal = false) => (
    <div className={`tj-card-stats${isModal ? ' tj-card-stats-modal' : ''}`}>
      {blockOutPending && (
        <div className="tj-card-action-row">
          <span
            className="tj-regroup-prompt"
            style={
              blockOutPending.kind === 'serve'
                ? { borderColor: CORD_PREVIEW_COLOR, color: '#bae6fd', background: 'rgba(56, 189, 248, 0.22)' }
                : { borderColor: BLOCK_PREVIEW_COLOR, color: '#fde68a', background: 'rgba(245, 158, 11, 0.22)' }
            }
          >
            {blockOutPending.kind === 'serve'
              ? 'Balle câblée : placez le 3e point (impact après filet)'
              : 'Bloc touché : placez le 3e point (OUT → # · terrain adverse → #/+/0// · camp → +/0//)'}
          </span>
          {typeof onCancelBlockOut === 'function' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setHover(null);
                onCancelBlockOut();
              }}
              title="Annuler le tracé en 3 points (Échap)"
            >
              Annuler
            </button>
          )}
        </div>
      )}

      {!readOnly && start && !blockOutPending && (
        <div className="tj-card-action-row">
          <span className="tj-drawing-badge">
            {startZoneName ? `Départ : ${startZoneName} · cliquez l’impact` : 'Départ posé · cliquez l’impact'}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => { setStart(null); setStartZoneName(null); setHover(null); }}
            title="Annuler le point de départ (Échap)"
          >
            Annuler
          </button>
        </div>
      )}

      {!isHeatmap && regrouping && selectedIndexes.length > 0 && (
        <div className="tj-card-action-row">
          <span className="tj-regroup-prompt">
            <Target size={12} />
            Cliquez le départ commun ({selectedIndexes.length})
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={cancelRegroup}
            title="Annuler le regroupement (Échap)"
          >
            Annuler
          </button>
        </div>
      )}

      {!isHeatmap && !regrouping && selectedIndexes.length > 0 && (
        <div className="tj-card-action-row">
          <span className="tj-sel-count" title="Flèches sélectionnées sur ce terrain">
            <Crosshair size={11} />
            {selectedIndexes.length} sél.
            <button type="button" className="tj-sel-clear" onClick={clearSelection} title="Effacer la sélection">
              <X size={11} />
            </button>
          </span>
          {canChangeServeType && selectedServeShots.length > 0 && (
            <span className="tj-serve-type-sel-group" role="group" aria-label="Modifier le type des services sélectionnés">
              <button
                type="button"
                className={`tj-serve-type-sel-btn${allSelectedSmashed ? ' active' : ''}`}
                onClick={() => onChangeServeType(selectedServeShots, 'smashed')}
                title="Passer tous les services sélectionnés en smashé (trait plein)"
              >
                <svg width="16" height="8" aria-hidden="true">
                  <line x1="1" y1="4" x2="15" y2="4" stroke="currentColor" strokeWidth="2" />
                </svg>
                Smashé
              </button>
              <button
                type="button"
                className={`tj-serve-type-sel-btn${allSelectedFloat ? ' active' : ''}`}
                onClick={() => onChangeServeType(selectedServeShots, 'float')}
                title="Passer tous les services sélectionnés en flottant (pointillés)"
              >
                <svg width="16" height="8" aria-hidden="true">
                  <line x1="1" y1="4" x2="15" y2="4" stroke="currentColor" strokeWidth="2" strokeDasharray="3 2" />
                </svg>
                Flottant
              </button>
            </span>
          )}
          {canChangeAttackType && selectedAttackShots.length > 0 && (
            <span className="tj-serve-type-sel-group" role="group" aria-label="Modifier le type des attaques sélectionnées">
              <button
                type="button"
                className={`tj-serve-type-sel-btn${allSelectedNormalAttack ? ' active' : ''}`}
                onClick={() => onChangeAttackType(selectedAttackShots, 'normal')}
                title="Passer toutes les attaques sélectionnées en frappée (flèche droite)"
              >
                <svg width="16" height="10" aria-hidden="true">
                  <line x1="1" y1="5" x2="15" y2="5" stroke="currentColor" strokeWidth="2" />
                </svg>
                Frappée
              </button>
              <button
                type="button"
                className={`tj-serve-type-sel-btn${allSelectedFeintAttack ? ' active' : ''}`}
                onClick={() => onChangeAttackType(selectedAttackShots, 'feinte')}
                title="Passer toutes les attaques sélectionnées en feinte (flèche en arc de cercle)"
              >
                <svg width="16" height="10" aria-hidden="true">
                  <path d="M 1 8 Q 8 0 15 8" fill="none" stroke="currentColor" strokeWidth="2" />
                </svg>
                Feinte
              </button>
            </span>
          )}
          {canRegroup && (
            <button
              type="button"
              className="tj-regroup-btn"
              onClick={startRegroup}
              title="Réunir les flèches sélectionnées sur un même point de départ"
            >
              <Target size={11} />
              Regrouper
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              className="tj-delete-sel-btn"
              onClick={deleteSelected}
              title="Supprimer les flèches sélectionnées (Suppr)"
            >
              <Trash size={11} />
              Suppr.
            </button>
          )}
          {typeof onWatchVideos === 'function' && countedShots.some((s) => s.timecode != null) && (
            <button
              type="button"
              className="tj-video-sel-btn"
              onClick={() => onWatchVideos(countedShots.filter((s) => s.timecode != null), player)}
              title="Voir la ou les vidéos correspondant aux flèches sélectionnées"
            >
              <Play size={11} />
              Vidéo ({countedShots.filter((s) => s.timecode != null).length})
            </button>
          )}
        </div>
      )}

      <div className="tj-card-chips-row">
        {activeResultChips.length > 0 ? (
          activeResultChips.map((r) => (
            <span key={r.id} className="tj-chip" style={{ borderColor: r.color, color: r.color }}>
              {r.short} {counts[r.id]}
            </span>
          ))
        ) : (
          !blockOutPending && !start && (
            <span className="tj-hint">
              {readOnly
                ? isHeatmap
                  ? 'Aucun impact'
                  : 'Aucune flèche'
                : 'Camp en bas ↑ cliquez départ puis arrivée'}
            </span>
          )
        )}

        {isHeatmap && shots.length > 0 && (
          <span className="tj-hint" style={{ marginLeft: 'auto' }}>
            {shots.length} impact{shots.length > 1 ? 's' : ''}
          </span>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`tj-card tj-card-vertical tj-kind-${kind}${shots.length === 0 ? ' is-empty' : ''} ${start || regrouping || blockOutPending ? 'drawing' : ''}${readOnly ? ' readonly selectable' : ''}`}
    >
      <div className="tj-card-head">
        <span className="tj-number" style={{ borderColor: roleColor(player?.role) }}>{player?.number}</span>
        <div className="tj-player-meta">
          <span className="tj-name" title={playerName}>{playerName}</span>
          <span className="tj-submeta">
            <span className="tj-role" style={{ color: roleColor(player?.role) }}>{roleShort(player?.role)}</span>
            {shots.length > 0 && (
              <span className="tj-total-pill pk-mono" title={`${shots.length} trajectoire(s)${successPct != null ? ` · ${successPct}% de points (#)` : ''}`}>
                {shots.length}{successPct != null ? ` · ${successPct}%#` : ''}
              </span>
            )}
          </span>
        </div>
        <span className="tj-card-actions">
          {!readOnly && shots.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm tj-icon-btn"
              onClick={onRemoveLast}
              title="Annuler la dernière flèche de ce joueur"
            >
              <Undo2 size={12} />
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm tj-icon-btn"
            onClick={() => setExpanded(true)}
            title="Agrandir le terrain vertical de ce joueur"
          >
            <Maximize2 size={12} />
          </button>
        </span>
      </div>

      <div className="tj-court-stage">
        <CourtSvg markerId={markerId} kind={kind} className={start || blockOutPending ? 'drawing' : ''} {...courtProps} />
      </div>

      {renderStatsBar(false)}

      <AnimatePresence>
        {expanded && (
          <motion.div
            className="modal-overlay tj-zoom-overlay"
            onClick={() => setExpanded(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <motion.div
              className="modal tj-zoom tj-zoom-vertical"
              onClick={(event) => event.stopPropagation()}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="tj-zoom-layout">
                <div className="tj-zoom-court-col">
                  <div className="tj-zoom-controls" role="toolbar" aria-label="Contrôles de zoom du terrain">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm tj-icon-btn"
                      onClick={() => applyZoom(zoomScale / 1.25)}
                      disabled={zoomScale <= COURT_ZOOM_MIN + 0.01}
                      title="Dézoomer"
                    >
                      <Minus size={13} />
                    </button>
                    <button
                      type="button"
                      className="tj-zoom-pct-btn pk-mono"
                      onClick={resetZoom}
                      title="Réinitialiser le zoom à 100 %"
                    >
                      {Math.round(zoomScale * 100)}%
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm tj-icon-btn"
                      onClick={() => applyZoom(zoomScale * 1.25)}
                      disabled={zoomScale >= COURT_ZOOM_MAX - 0.01}
                      title="Zoomer sur le terrain (jusqu'à 400 %)"
                    >
                      <Plus size={13} />
                    </button>
                    {zoomScale > 1.01 && (
                      <>
                        <button
                          type="button"
                          className={`btn btn-sm ${panMode ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => setPanMode((v) => !v)}
                          title="Activer le déplacement du terrain zoomé au glisser (ou utilisez le clic droit)"
                        >
                          <Hand size={13} /> Déplacer
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm tj-icon-btn"
                          onClick={resetZoom}
                          title="Recentrer à 100 %"
                        >
                          <RotateCcw size={13} />
                        </button>
                      </>
                    )}
                  </div>
                  <CourtSvg
                    markerId={`${markerId}-big`}
                    kind={kind}
                    className="tj-court-big"
                    customViewBox={zoomScale > 1.01 ? zoomVb : null}
                    panEnabled={zoomScale > 1.01}
                    panMode={panMode && zoomScale > 1.01}
                    panning={panning}
                    onZoomWheel={handleZoomWheel}
                    onPanStart={handlePanStart}
                    onPanMove={handlePanMove}
                    onPanEnd={handlePanEnd}
                    {...courtProps}
                  />
                  <div className="tj-zoom-hint">
                    {zoomScale > 1.01
                      ? 'Molette : zoomer · Clic droit ou « Déplacer » : naviguer sur le terrain'
                      : 'Utilisez la molette ou + / − pour zoomer sur une zone du terrain'}
                  </div>
                </div>

                <div className="tj-zoom-side-col">
                  <div className="tj-card-head tj-zoom-head">
                    <span className="tj-number" style={{ borderColor: roleColor(player?.role) }}>{player?.number}</span>
                    <div className="tj-player-meta">
                      <span className="tj-name">{playerName}</span>
                      <span className="tj-submeta">
                        <span className="tj-role" style={{ color: roleColor(player?.role) }}>{roleShort(player?.role)}</span>
                        <span className="tj-total-pill pk-mono">
                          {shots.length} flèche{shots.length > 1 ? 's' : ''}
                          {successPct != null ? ` · ${successPct}% #` : ''}
                        </span>
                      </span>
                    </div>
                    <span className="tj-card-actions">
                      {!readOnly && shots.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={onRemoveLast}
                          title="Annuler la dernière flèche de ce joueur"
                        >
                          <Undo2 size={13} /> Annuler
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setExpanded(false)}
                        title="Fermer la vue agrandie"
                      >
                        <Minimize2 size={13} /> Fermer
                      </button>
                    </span>
                  </div>

                  <div className="tj-zoom-orientation-card">
                    <div>
                      <span className={`tj-orient-tag ${flipped ? 'own' : 'foe'}`}>HAUT{flipped ? ' ▼' : ''}</span>{' '}
                      {flipped ? 'Joueur suivi' : 'Camp adverse'} : <strong>{flipped ? teams.left : (teams.right || 'Adversaire')}</strong>
                    </div>
                    <div>
                      <span className={`tj-orient-tag ${flipped ? 'foe' : 'own'}`}>BAS{flipped ? '' : ' ▲'}</span>{' '}
                      {flipped ? 'Camp adverse' : 'Joueur suivi'} : <strong>{flipped ? (teams.right || 'Adversaire') : teams.left}</strong>
                    </div>
                  </div>

                  {renderStatsBar(true)}

                  <p className="dv-hint" style={{ margin: 0, lineHeight: 1.5 }}>
                    {isHeatmap
                      ? 'Mode HeatMap : densité thermique des points d’impact (du bleu au rouge vif) et pourcentage par zone touchée sur le terrain vertical.'
                      : readOnly
                        ? canRegroup || canDelete
                          ? 'Glissez sur le terrain vertical (ou cliquez sur une flèche) pour sélectionner une zone de trajectoires, puis utilisez « Regrouper », « Suppr. » ou « Vidéo ».'
                          : 'Consultation : glissez sur le terrain pour isoler un faisceau de flèches en violet et afficher ses compteurs.'
                        : 'Annotation : votre joueur est dans le camp du BAS et frappe vers le HAUT. 1er clic = départ · 2e clic = arrivée (dans la zone transparente derrière le filet = tracé d’un 3e point pour une touche au bloc en attaque ou une balle câblée au service).'}
                  </p>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
