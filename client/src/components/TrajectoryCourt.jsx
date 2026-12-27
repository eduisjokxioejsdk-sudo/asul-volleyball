// ============================================================================
// Terrain de trajectoire : un terrain complet aux proportions réelles
// (18 m × 9 m, filet au centre) sur lequel on trace, regroupe et consulte
// (en mode Flèches ou HeatMap) les frappes d'un joueur avec notations DataVolley.
//
// Marquage :
//   • 1er clic = point de départ · 2e clic = point d'arrivée (ou impact bloc) :
//       - hors des lignes ou dans le filet → '=' automatique (flèche rouge) ;
//       - dans la zone de bloc (attaque, affichée en transparence au survol)
//         → active le tracé d'un 3e point :
//             • 3e point OUT → '#' automatique (bloc-out, flèche verte) ;
//             • 3e point dans le terrain → choix entre '+', '0' ou '/' ;
//       - dans le terrain adverse → popup des notations DataVolley.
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
  SELECTION_COLOR,
  TRAJECTORY_COURT,
  TRAJECTORY_MARKERS,
  TRAJECTORY_VIEWBOX,
  TRAJECTORY_VIEWBOX_STR,
  attackOriginSide,
  blockReboundOutcome,
  blockZoneRect,
  computeHeatmap,
  countByResult,
  isHoveringNetBand,
  isPointInBlockZone,
  isPointNearBlockZone,
  landingOutcome,
  normalizeRect,
  resultColor,
  resultLabel,
  resultMarkerKey,
  resultsForKind,
  selectedShotIndexes,
  selectedShots,
  shotPath,
  svgPointFromEvent,
} from '../utils/trajectory.js';
import { Crosshair, Maximize2, Minimize2, Play, Target, Trash, Undo2, X } from './icons';

const ZONE_KEYS = Object.keys(ZONE_CELLS);
const SIDES = ['left', 'right'];
const DRAG_THRESHOLD = 1.5;

/** Titre écrit sur le terrain selon le type de frappe affiché. */
const KIND_TITLES = {
  serve: 'SERVICES',
  attack: 'ATTAQUE',
  all: 'SERVICES + ATTAQUE',
};

/** Terrain cliquable : rendu à l'identique dans la carte et en version agrandie. */
function CourtSvg({
  markerId,
  kind,
  displayMode = 'arrows',
  teams,
  shots,
  start,
  hover,
  blockOutPending,
  regrouping,
  regroupHover,
  readOnly,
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
  const capturedRef = useRef(false);
  const pointOf = (event) => svgPointFromEvent(event.currentTarget, event);
  const isHeatmap = displayMode === 'heatmap';
  const selectable = Boolean(!isHeatmap && canSelectShots && typeof onSelectStart === 'function');
  const selected = useMemo(() => new Set(selectedIndexes || []), [selectedIndexes]);
  const hasSelection = selected.size > 0;

  const heatmap = useMemo(
    () => (isHeatmap ? computeHeatmap(shots) : null),
    [isHeatmap, shots]
  );

  const handleClick = (event) => {
    if (isHeatmap || !onCourtClick) return;
    const point = pointOf(event);
    if (!point) return;
    const shotEl = event.target?.closest?.('[data-shot-index]');
    const rawIdx = shotEl ? Number(shotEl.getAttribute('data-shot-index')) : -1;
    const hitIdx = Number.isInteger(rawIdx) && rawIdx >= 0 ? rawIdx : null;
    onCourtClick(point, hitIdx, event);
  };

  const handlePointerDown = (event) => {
    if (!selectable) return;
    if (event.button != null && event.button !== 0) return;
    const point = pointOf(event);
    if (!point) return;
    capturedRef.current = false;
    onSelectStart(point, Boolean(event.shiftKey));
  };

  const handleMove = (event) => {
    if (isHeatmap) return;
    const trackHover = !readOnly && (Boolean(start) || Boolean(blockOutPending) || kind === 'attack');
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

  // Zone de bloc en attaque : affichée en transparence au survol (ou pendant le 3e point).
  const canShowBlockZone = !isHeatmap && !readOnly && !regrouping && kind === 'attack';
  const blockOrigin = blockOutPending
    ? attackOriginSide(blockOutPending.start)
    : attackOriginSide(start);
  const blockRect = canShowBlockZone ? blockZoneRect(blockOrigin) : null;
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
        : COLOR_GREEN
    : null;
  const previewMarker = previewOutcome
    ? previewOutcome.type === 'auto'
      ? 'eq'
      : previewOutcome.type === 'block'
        ? 'block'
        : 'hash'
    : null;

  return (
    <svg
      viewBox={TRAJECTORY_VIEWBOX_STR}
      className={`tj-court-svg tj-kind-${kind}${selectable ? ' selectable' : ''}${regrouping ? ' regrouping' : ''}${isHeatmap ? ' heatmap' : ''} ${className || ''}`}
      preserveAspectRatio="xMidYMid meet"
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handleMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => {
        if (onLeave) onLeave();
      }}
      role="img"
      aria-label={`Terrain de trajectoire — ${teams.left}${teams.right ? ` contre ${teams.right}` : ''}`}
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

      {/* Zone libre : c'est là qu'on vise un service raté ou un ballon sorti. */}
      <rect
        className="tj-court-free"
        x={TRAJECTORY_VIEWBOX.x}
        y={TRAJECTORY_VIEWBOX.y}
        width={TRAJECTORY_VIEWBOX.w}
        height={TRAJECTORY_VIEWBOX.h}
        rx="4"
      />

      {/* Fond du terrain : 18 m × 9 m */}
      <rect
        className="tj-court-field"
        x={TRAJECTORY_COURT.x}
        y={TRAJECTORY_COURT.y}
        width={TRAJECTORY_COURT.w}
        height={TRAJECTORY_COURT.h}
        stroke="none"
      />

      {/* Couche thermique (mode HeatMap uniquement), dessinée sous les lignes du terrain */}
      {isHeatmap && heatmap && heatmap.cells.length > 0 && (
        <g className="tj-heatmap-layer" filter={`url(#${markerId}-heatblur)`} pointerEvents="none">
          {heatmap.cells.map((cell, idx) => (
            <rect
              key={`hm-${idx}`}
              x={cell.x}
              y={cell.y}
              width={cell.w}
              height={cell.h}
              fill={cell.color}
              fillOpacity={cell.opacity}
            />
          ))}
        </g>
      )}

      {/* Contour du terrain et lignes des 3 m (au-dessus de la HeatMap pour rester nets) */}
      <rect
        x={TRAJECTORY_COURT.x}
        y={TRAJECTORY_COURT.y}
        width={TRAJECTORY_COURT.w}
        height={TRAJECTORY_COURT.h}
        fill="none"
        stroke="var(--text-primary)"
        strokeWidth="1.2"
        pointerEvents="none"
      />
      <line
        x1={TRAJECTORY_COURT.netX - TRAJECTORY_COURT.attack}
        y1={TRAJECTORY_COURT.top}
        x2={TRAJECTORY_COURT.netX - TRAJECTORY_COURT.attack}
        y2={TRAJECTORY_COURT.bottom}
        stroke="var(--text-primary)"
        strokeWidth="0.8"
        opacity="0.8"
        pointerEvents="none"
      />
      <line
        x1={TRAJECTORY_COURT.netX + TRAJECTORY_COURT.attack}
        y1={TRAJECTORY_COURT.top}
        x2={TRAJECTORY_COURT.netX + TRAJECTORY_COURT.attack}
        y2={TRAJECTORY_COURT.bottom}
        stroke="var(--text-primary)"
        strokeWidth="0.8"
        opacity="0.8"
        pointerEvents="none"
      />

      {/* Filet (+ surbrillance rouge quand le 2e point vise le filet) */}
      <rect
        x={TRAJECTORY_COURT.netX - (hoveringNet ? 1.8 : 0.8)}
        y={TRAJECTORY_COURT.top - 4}
        width={hoveringNet ? 3.6 : 1.6}
        height={TRAJECTORY_COURT.h + 8}
        fill={hoveringNet ? COLOR_RED : 'var(--accent)'}
        opacity={hoveringNet ? 0.45 : 0.3}
        pointerEvents="none"
      />
      <line
        x1={TRAJECTORY_COURT.netX}
        y1={TRAJECTORY_COURT.top}
        x2={TRAJECTORY_COURT.netX}
        y2={TRAJECTORY_COURT.bottom}
        stroke={hoveringNet ? COLOR_RED : 'var(--text-primary)'}
        strokeWidth={hoveringNet ? 1.3 : 0.7}
        opacity={hoveringNet ? 0.95 : 0.75}
        pointerEvents="none"
      />
      {hoveringNet && (
        <text
          x={TRAJECTORY_COURT.netX}
          y={TRAJECTORY_COURT.bottom + 9}
          textAnchor="middle"
          fontSize="4.2"
          fontWeight="800"
          fill={COLOR_RED}
          pointerEvents="none"
        >
          FILET (=)
        </text>
      )}

      {/* Zone de bloc en transparence au survol (mode Attaque) */}
      {showBlockZone && blockRect && (
        <g className="tj-block-zone" pointerEvents="none">
          <rect
            x={blockRect.x}
            y={blockRect.y}
            width={blockRect.w}
            height={blockRect.h}
            fill={hoveringBlock ? 'rgba(245, 158, 11, 0.30)' : 'rgba(245, 158, 11, 0.14)'}
            stroke="#f59e0b"
            strokeWidth={hoveringBlock ? 0.9 : 0.6}
            strokeDasharray={hoveringBlock ? undefined : '2.4 1.8'}
          />
          <text
            x={blockRect.x + blockRect.w / 2}
            y={blockRect.y + blockRect.h / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            transform={`rotate(-90 ${blockRect.x + blockRect.w / 2} ${blockRect.y + blockRect.h / 2})`}
            fontSize="4.6"
            fontWeight="800"
            letterSpacing="1.2"
            fill="#fde68a"
            opacity={hoveringBlock ? 0.95 : 0.65}
          >
            BLOC
          </text>
        </g>
      )}

      {/* Points d'impact précis en mode HeatMap */}
      {isHeatmap && heatmap && heatmap.points.map((pt, idx) => (
        <circle
          key={`hmp-${idx}`}
          cx={pt.x}
          cy={pt.y}
          r="1.15"
          fill="#ffffff"
          fillOpacity="0.82"
          stroke="rgba(15, 15, 18, 0.72)"
          strokeWidth="0.35"
          pointerEvents="none"
        />
      ))}

      {/* Numérotation des zones (filigrane) ou badges % par zone en mode HeatMap */}
      {SIDES.map((side) =>
        ZONE_KEYS.map((zone) => {
          const [depth, width] = ZONE_CELLS[zone];
          const p = xyFrom(depth, width, side);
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
                  fill="rgba(15, 15, 18, 0.72)"
                  stroke="rgba(255, 255, 255, 0.25)"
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
              fontSize="3.6"
              fontWeight="700"
              fill="var(--text-muted)"
              opacity="0.35"
              pointerEvents="none"
            >
              {zone}
            </text>
          );
        })
      )}

      {/* Repère de la frappe, écrit sur le terrain (visible aussi en agrandi) */}
      <text
        className="tj-court-kind"
        x={TRAJECTORY_VIEWBOX.x + 2}
        y={TRAJECTORY_VIEWBOX.y + 8}
        fontSize="6"
        fontWeight="800"
      >
        {KIND_TITLES[kind] || 'ATTAQUE'}
        {isHeatmap ? ' · HEATMAP' : ''}
      </text>

      {/* Nom du camp à gauche (celui qu'on marque) et de l'adversaire à droite */}
      <text x={TRAJECTORY_COURT.x + 1} y={TRAJECTORY_COURT.top - 6} fontSize="5" fontWeight="800" fill="var(--text-secondary)">
        {teams.left}
      </text>
      <text
        x={TRAJECTORY_COURT.x + TRAJECTORY_COURT.w - 1}
        y={TRAJECTORY_COURT.top - 6}
        textAnchor="end"
        fontSize="5"
        fontWeight="800"
        fill="var(--text-muted)"
      >
        {teams.right || 'Adversaire'}
      </text>

      {/* Flèches (mode Flèches uniquement) */}
      {!isHeatmap && shots.map((shot, index) => {
        const shotKind = shot.kind || (kind === 'serve' ? 'serve' : 'attack');
        const color = resultColor(shot.result, shotKind);
        const mKey = resultMarkerKey(shot.result, shotKind);
        const path = shotPath(shot.start, shot.end, shot.result, shot.via);
        const isSelected = selected.has(index);
        const strokeColor = isSelected ? SELECTION_COLOR : color;
        const isFloatServe = shotKind === 'serve' && shot.serve_type === 'float';
        const serveTypeTitle = shotKind === 'serve' ? (isFloatServe ? ' (Flottant)' : ' (Smashé)') : '';
        return (
          <g
            key={shot.id ?? `${shot.result}-${index}`}
            data-shot-index={index}
            className={`${isSelected ? 'tj-shot selected' : 'tj-shot'}${canClickShots ? ' clickable' : ''}`}
            opacity={hasSelection && !isSelected ? 0.22 : 1}
          >
            <title>{`${resultLabel(shot.result, shotKind)}${serveTypeTitle} — de (${shot.start.x} ; ${shot.start.y})${shot.via ? ` via bloc (${shot.via.x} ; ${shot.via.y})` : ''} à (${shot.end.x} ; ${shot.end.y})`}</title>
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
                opacity={regrouping && regroupHover ? 0.18 : 0.4}
              />
            )}
            <path
              d={path.d}
              fill="none"
              stroke={strokeColor}
              strokeWidth={isSelected ? 2.4 : 1.5}
              strokeDasharray={isFloatServe ? '3.2 2.4' : undefined}
              strokeLinecap="round"
              opacity={isSelected && regrouping && regroupHover ? 0.35 : 1}
              markerEnd={isSelected ? `url(#${markerId}-selection)` : `url(#${markerId}-${mKey})`}
            />
            <circle
              cx={shot.start.x}
              cy={shot.start.y}
              r={isSelected ? 1.9 : 1.5}
              fill={strokeColor}
              fillOpacity={isSelected && regrouping && regroupHover ? 0.35 : 0.8}
            />
            {shot.via && (
              <circle cx={shot.via.x} cy={shot.via.y} r={isSelected ? 1.7 : 1.3} fill={strokeColor} />
            )}
            <circle cx={shot.end.x} cy={shot.end.y} r={isSelected ? 1.5 : 1.1} fill={strokeColor} />
          </g>
        );
      })}

      {/* Aperçu en direct du regroupement */}
      {!isHeatmap && regrouping && regroupHover && hasSelection && (
        <g className="tj-regroup-preview" pointerEvents="none">
          {selectedIndexes.map((idx) => {
            const shot = shots[idx];
            if (!shot) return null;
            const shotKind = shot.kind || (kind === 'serve' ? 'serve' : 'attack');
            const mKey = resultMarkerKey(shot.result, shotKind);
            const previewPath = shotPath(regroupHover, shot.end, shot.result, shot.via);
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
            cx={regroupHover.x}
            cy={regroupHover.y}
            r="3.6"
            fill="none"
            stroke={SELECTION_COLOR}
            strokeWidth="0.9"
          />
          <circle
            cx={regroupHover.x}
            cy={regroupHover.y}
            r="1.9"
            fill="var(--accent)"
            stroke="#151311"
            strokeWidth="0.45"
          />
        </g>
      )}

      {/* Zone de sélection en cours */}
      {!isHeatmap && !regrouping && selection && (selection.w > 0 || selection.h > 0) && (
        <rect
          className="tj-sel-rect"
          x={selection.x}
          y={selection.y}
          width={selection.w}
          height={selection.h}
        />
      )}

      {/* Tracé en cours (2e point) : départ posé, aperçu jusqu'au curseur */}
      {!isHeatmap && start && (
        <g pointerEvents="none">
          <circle cx={start.x} cy={start.y} r="2.2" fill="var(--accent)" stroke="#151311" strokeWidth="0.4" />
          {hover && previewStroke && (
            <>
              <path
                d={shotPath(start, hover, '#').d}
                fill="none"
                stroke={previewStroke}
                strokeWidth="1.3"
                strokeDasharray="4 3"
                markerEnd={previewMarker ? `url(#${markerId}-${previewMarker})` : undefined}
                opacity="0.92"
              />
              {previewOutcome?.type === 'block' && (
                <circle
                  cx={hover.x}
                  cy={hover.y}
                  r="2.6"
                  fill="rgba(245, 158, 11, 0.25)"
                  stroke={BLOCK_PREVIEW_COLOR}
                  strokeWidth="0.7"
                />
              )}
            </>
          )}
        </g>
      )}

      {/* 3e point après touche au bloc : OUT → vert (#), dans le terrain → choix (+ / 0 / /) */}
      {!isHeatmap && blockOutPending && (() => {
        const rebound = hover ? blockReboundOutcome(hover) : null;
        const isOutWin = rebound?.type === 'auto';
        const pendingColor = isOutWin ? COLOR_GREEN : rebound ? COLOR_BLUE : BLOCK_PREVIEW_COLOR;
        const pendingMarker = isOutWin ? 'hash' : rebound ? 'plus' : 'block';
        return (
          <g pointerEvents="none">
            <path
              d={shotPath(blockOutPending.start, blockOutPending.via, '#').d}
              fill="none"
              stroke={pendingColor}
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <circle cx={blockOutPending.start.x} cy={blockOutPending.start.y} r="1.6" fill={pendingColor} />
            <circle
              cx={blockOutPending.via.x}
              cy={blockOutPending.via.y}
              r="2.2"
              fill={BLOCK_PREVIEW_COLOR}
              stroke="#151311"
              strokeWidth="0.45"
            />
            {hover && (
              <>
                <path
                  d={shotPath(blockOutPending.via, hover, '#').d}
                  fill="none"
                  stroke={pendingColor}
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                  markerEnd={`url(#${markerId}-${pendingMarker})`}
                  opacity="0.95"
                />
                <text
                  x={hover.x}
                  y={hover.y - 3.2}
                  textAnchor="middle"
                  fontSize="4.4"
                  fontWeight="800"
                  fill={pendingColor}
                >
                  {isOutWin ? '# (Bloc-out)' : '+ / 0 / /'}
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
 * Carte d'un joueur : nom au-dessus du terrain, flèches ou HeatMap de service / d'attaque.
 */
export default function TrajectoryCourt({
  player,
  shots = [],
  kind,
  displayMode = 'arrows',
  teams,
  onComplete,
  blockOutPending = null,
  onCompleteBlockOut,
  onCancelBlockOut,
  onRemoveLast,
  onRegroup,
  onDeleteShots,
  onWatchVideos,
  readOnly = false,
}) {
  const uid = String(useId() || 'tj').replace(/[^a-zA-Z0-9]/g, '');
  const markerId = `tjm-${uid}`;
  const [start, setStart] = useState(null);
  const [hover, setHover] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [regrouping, setRegrouping] = useState(false);
  const [regroupHover, setRegroupHover] = useState(null);

  const dragStateRef = useRef(null);
  const suppressNextClickRef = useRef(false);

  const isHeatmap = displayMode === 'heatmap';
  const canRegroup = !isHeatmap && typeof onRegroup === 'function';
  const canDelete = !isHeatmap && typeof onDeleteShots === 'function';

  const selectedIndexes = useMemo(
    () => selectedIds.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < shots.length),
    [selectedIds, shots.length]
  );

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
      setStart(point);
      setHover(null);
      return;
    }
    const from = start;
    const outcome = landingOutcome(from, point, kind);
    setStart(null);
    setHover(null);
    onComplete(from, point, outcome);
  };

  const handleCourtMove = (point) => {
    if (regrouping) {
      setRegroupHover(point);
      return;
    }
    if (!readOnly && (start || blockOutPending || kind === 'attack')) {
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

    // 3. Mode annotation : clic direct sur une flèche (hors tracé en cours) = sélection/désélection.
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

  const canSelectShots = !isHeatmap && shots.length > 0 && !start && !regrouping && !blockOutPending;
  const canClickShots = canSelectShots;

  const courtProps = {
    displayMode,
    teams,
    shots,
    start: readOnly ? null : start,
    hover: readOnly ? null : hover,
    blockOutPending: readOnly ? null : blockOutPending,
    regrouping,
    regroupHover,
    readOnly,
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

  const renderStatsBar = () => (
    <div className="tj-card-stats">
      {blockOutPending && (
        <>
          <span className="tj-regroup-prompt" style={{ borderColor: BLOCK_PREVIEW_COLOR, color: '#fde68a', background: 'rgba(245, 158, 11, 0.22)' }}>
            Touche au bloc : tracez le 3e point (OUT → # vert · terrain → +, 0 ou /)
          </span>
          {typeof onCancelBlockOut === 'function' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setHover(null);
                onCancelBlockOut();
              }}
              title="Annuler le tracé au bloc (Échap)"
            >
              Annuler
            </button>
          )}
        </>
      )}

      {!blockOutPending && shots.length === 0 && (
        <span className="tj-hint">
          {readOnly
            ? isHeatmap
              ? 'Aucun impact pour ce joueur.'
              : 'Aucune flèche pour ce joueur.'
            : '1er clic : départ · 2e clic : arrivée (ou zone de bloc).'}
        </span>
      )}

      {!blockOutPending && isHeatmap && shots.length > 0 && (
        <span className="tj-hint">
          HeatMap · {shots.length} impact{shots.length > 1 ? 's' : ''}
        </span>
      )}

      {!blockOutPending && !isHeatmap && shots.length > 0 && selectedIndexes.length === 0 && !start && (
        <span className="tj-hint">
          {readOnly
            ? 'Glissez sur le terrain (ou cliquez sur une flèche) pour sélectionner.'
            : '1er clic : départ · 2e clic : arrivée · Cliquez sur une flèche (ou glissez) pour sélectionner.'}
        </span>
      )}

      {!isHeatmap && regrouping && selectedIndexes.length > 0 && (
        <>
          <span className="tj-regroup-prompt">
            <Target size={12} />
            Cliquez sur le terrain pour choisir le départ commun ({selectedIndexes.length})
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={cancelRegroup}
            title="Annuler le regroupement (Échap)"
          >
            Annuler
          </button>
        </>
      )}

      {!isHeatmap && !regrouping && selectedIndexes.length > 0 && (
        <>
          <span className="tj-sel-count" title="Flèches sélectionnées sur ce terrain">
            <Crosshair size={12} />
            {selectedIndexes.length} flèche{selectedIndexes.length > 1 ? 's' : ''} sélectionnée{selectedIndexes.length > 1 ? 's' : ''}
            <button type="button" className="tj-sel-clear" onClick={clearSelection} title="Effacer la sélection">
              <X size={11} />
            </button>
          </span>
          {canRegroup && (
            <button
              type="button"
              className="tj-regroup-btn"
              onClick={startRegroup}
              title="Réunir les flèches sélectionnées sur un même point de départ en conservant leurs points d’arrivée"
            >
              <Target size={12} />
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
              <Trash size={12} />
              Supprimer
            </button>
          )}
          {typeof onWatchVideos === 'function' && countedShots.some((s) => s.timecode != null) && (
            <button
              type="button"
              className="tj-video-sel-btn"
              onClick={() => onWatchVideos(countedShots.filter((s) => s.timecode != null), player)}
              title="Voir la ou les vidéos correspondant aux flèches sélectionnées"
            >
              <Play size={12} />
              {countedShots.filter((s) => s.timecode != null).length === 1
                ? 'Voir la vidéo'
                : `Voir les vidéos (${countedShots.filter((s) => s.timecode != null).length})`}
            </button>
          )}
          <span className="tj-hint">Compteurs de la sélection :</span>
        </>
      )}

      {kindResults.filter((r) => counts[r.id] > 0).map((r) => (
        <span key={r.id} className="tj-chip" style={{ borderColor: r.color, color: r.color }}>
          {r.short} {counts[r.id]}
        </span>
      ))}
    </div>
  );

  return (
    <div
      className={`tj-card tj-kind-${kind} ${start || regrouping || blockOutPending ? 'drawing' : ''}${readOnly ? ' readonly selectable' : ''}`}
    >
      <div className="tj-card-head">
        <span className="tj-number" style={{ borderColor: roleColor(player?.role) }}>{player?.number}</span>
        <span className="tj-name" title={playerName}>{playerName}</span>
        <span className="tj-role" style={{ color: roleColor(player?.role) }}>{roleShort(player?.role)}</span>
        <span className="tj-card-actions">
          {!readOnly && shots.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onRemoveLast}
              title="Annuler la dernière flèche de ce joueur"
            >
              <Undo2 size={12} />
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setExpanded(true)}
            title="Agrandir le terrain de ce joueur"
          >
            <Maximize2 size={12} />
          </button>
        </span>
      </div>

      <CourtSvg markerId={markerId} kind={kind} className={start || blockOutPending ? 'drawing' : ''} {...courtProps} />

      {renderStatsBar()}

      <AnimatePresence>
        {expanded && (
          <motion.div
            className="modal-overlay tj-zoom-overlay"
            onClick={() => setExpanded(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <motion.div
              className="modal tj-zoom"
              onClick={(event) => event.stopPropagation()}
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
            >
              <div className="tj-card-head">
                <span className="tj-number" style={{ borderColor: roleColor(player?.role) }}>{player?.number}</span>
                <span className="tj-name">{playerName}</span>
                <span className="tj-card-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setExpanded(false)} title="Réduire">
                    <Minimize2 size={13} />
                  </button>
                </span>
              </div>
              <CourtSvg markerId={`${markerId}-big`} kind={kind} className="tj-court-big" {...courtProps} />
              {renderStatsBar()}
              <p className="dv-hint">
                {isHeatmap
                  ? 'Mode HeatMap : densité thermique des points d’impact (du bleu au rouge vif) et pourcentage par zone touchée.'
                  : readOnly
                    ? canRegroup || canDelete
                      ? 'Glissez sur le terrain (ou cliquez sur une flèche) pour sélectionner une ou plusieurs flèches, puis utilisez « Regrouper » (pour choisir un départ commun) ou « Supprimer ».'
                      : 'Consultation : glissez sur le terrain pour désigner une zone — les flèches concernées passent en violet et les compteurs du bas se limitent à cette sélection.'
                    : '1er clic : point de départ · 2e clic : point d’arrivée (hors limites ou filet = faute « = » rouge ; dans la zone de bloc en attaque = 3e point).'}
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
