// ============================================================================
// Terrain de trajectoire : un terrain complet aux proportions réelles
// (18 m × 9 m, filet au centre) sur lequel on trace et regroupe les flèches
// d'un joueur.
//
//   1er clic = point de départ · 2e clic = point d'arrivée.
//   • arrivée hors des lignes  → flèche rouge immédiate (issue « out ») ;
//   • arrivée dans le terrain  → le parent ouvre la popup des issues
//     (onComplete reçoit alors result = null).
//
// Sélection & regroupement :
//   • un glissement sur le terrain désigne une zone : les flèches traversées
//     passent en violet « flashy » et sont comptées (en consultation on peut
//     aussi cliquer directement sur une flèche ; en marquage avec Maj+clic ou
//     dès qu'une sélection est active) ;
//   • quand des flèches sont sélectionnées et que `onRegroup` est fourni, le
//     bouton « Regrouper » apparaît : cliquer dessus puis cliquer sur le
//     terrain réunit leurs points de départ sur l'emplacement choisi tout en
//     conservant leurs points d'arrivée.
// ============================================================================

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { roleColor, roleShort } from '../utils/lineup.js';
import { ZONE_CELLS, xyFrom } from '../utils/courtGeometry.js';
import {
  SELECTION_COLOR,
  TRAJECTORY_COURT,
  TRAJECTORY_RESULTS,
  TRAJECTORY_VIEWBOX,
  TRAJECTORY_VIEWBOX_STR,
  countByResult,
  landingResult,
  normalizeRect,
  resultColor,
  resultLabel,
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
  teams,
  shots,
  start,
  hover,
  blockOutPending,
  regrouping,
  regroupHover,
  onCourtClick,
  onMove,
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
  const selectable = Boolean(canSelectShots && typeof onSelectStart === 'function');
  const selected = useMemo(() => new Set(selectedIndexes || []), [selectedIndexes]);
  const hasSelection = selected.size > 0;

  const handleClick = (event) => {
    if (!onCourtClick) return;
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
    const needPoint = selectable || Boolean(start) || Boolean(regrouping);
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

    if (onMove && (start || regrouping || blockOutPending)) {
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

  // Aperçu du tracé en cours : la couleur annonce déjà si la cible est dehors.
  const previewResult = start && hover ? landingResult(hover) || 'point' : null;

  return (
    <svg
      viewBox={TRAJECTORY_VIEWBOX_STR}
      className={`tj-court-svg tj-kind-${kind}${selectable ? ' selectable' : ''}${regrouping ? ' regrouping' : ''} ${className || ''}`}
      preserveAspectRatio="xMidYMid meet"
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handleMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      role="img"
      aria-label={`Terrain de trajectoire — ${teams.left}${teams.right ? ` contre ${teams.right}` : ''}`}
    >
      <defs>
        {TRAJECTORY_RESULTS.map((r) => (
          <marker
            key={r.id}
            id={`${markerId}-${r.id}`}
            viewBox="0 0 8 8"
            refX="6.6"
            refY="4"
            markerWidth="4"
            markerHeight="4"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 8 4 L 0 8 z" fill={r.color} />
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

      {/* Terrain : 18 m × 9 m (teinté selon la frappe : service ou attaque) */}
      <rect
        className="tj-court-field"
        x={TRAJECTORY_COURT.x}
        y={TRAJECTORY_COURT.y}
        width={TRAJECTORY_COURT.w}
        height={TRAJECTORY_COURT.h}
        stroke="var(--text-primary)"
        strokeWidth="1.2"
      />

      {/* Lignes d'attaque, à 3 m de chaque côté du filet */}
      <line
        x1={TRAJECTORY_COURT.netX - TRAJECTORY_COURT.attack}
        y1={TRAJECTORY_COURT.top}
        x2={TRAJECTORY_COURT.netX - TRAJECTORY_COURT.attack}
        y2={TRAJECTORY_COURT.bottom}
        stroke="var(--text-primary)"
        strokeWidth="0.8"
        opacity="0.8"
      />
      <line
        x1={TRAJECTORY_COURT.netX + TRAJECTORY_COURT.attack}
        y1={TRAJECTORY_COURT.top}
        x2={TRAJECTORY_COURT.netX + TRAJECTORY_COURT.attack}
        y2={TRAJECTORY_COURT.bottom}
        stroke="var(--text-primary)"
        strokeWidth="0.8"
        opacity="0.8"
      />

      {/* Filet */}
      <rect
        x={TRAJECTORY_COURT.netX - 0.8}
        y={TRAJECTORY_COURT.top - 4}
        width="1.6"
        height={TRAJECTORY_COURT.h + 8}
        fill="var(--accent)"
        opacity="0.3"
      />
      <line
        x1={TRAJECTORY_COURT.netX}
        y1={TRAJECTORY_COURT.top}
        x2={TRAJECTORY_COURT.netX}
        y2={TRAJECTORY_COURT.bottom}
        stroke="var(--text-primary)"
        strokeWidth="0.7"
        opacity="0.75"
      />

      {/* Numérotation des zones (filigrane) pour se repérer comme en DataVolley */}
      {SIDES.map((side) =>
        ZONE_KEYS.map((zone) => {
          const [depth, width] = ZONE_CELLS[zone];
          const p = xyFrom(depth, width, side);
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

      {/* Flèches déjà marquées : trait droit, ou arc de cercle pour les feintes.
          Celles qui sont sélectionnées passent en violet « flashy » (les autres
          s'effacent pour bien les distinguer). */}
      {shots.map((shot, index) => {
        const color = resultColor(shot.result);
        const path = shotPath(shot.start, shot.end, shot.result, shot.via);
        const isSelected = selected.has(index);
        const strokeColor = isSelected ? SELECTION_COLOR : color;
        const isFloatServe = shot.kind === 'serve' && shot.serve_type === 'float';
        const serveTypeTitle = shot.kind === 'serve' ? (isFloatServe ? ' (Flottant)' : ' (Smashé)') : '';
        return (
          <g
            key={shot.id ?? `${shot.result}-${index}`}
            data-shot-index={index}
            className={`${isSelected ? 'tj-shot selected' : 'tj-shot'}${canClickShots ? ' clickable' : ''}`}
            opacity={hasSelection && !isSelected ? 0.22 : 1}
          >
            <title>{`${resultLabel(shot.result)}${serveTypeTitle} — de (${shot.start.x} ; ${shot.start.y})${shot.via ? ` via (${shot.via.x} ; ${shot.via.y})` : ''} à (${shot.end.x} ; ${shot.end.y})`}</title>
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
              markerEnd={isSelected ? `url(#${markerId}-selection)` : `url(#${markerId}-${shot.result})`}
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

      {/* Aperçu en direct du regroupement : éventail depuis le curseur vers chaque point d'arrivée conservé */}
      {regrouping && regroupHover && hasSelection && (
        <g className="tj-regroup-preview" pointerEvents="none">
          {selectedIndexes.map((idx) => {
            const shot = shots[idx];
            if (!shot) return null;
            const previewPath = shotPath(regroupHover, shot.end, shot.result);
            return (
              <path
                key={`rg-${idx}`}
                d={previewPath.d}
                fill="none"
                stroke={resultColor(shot.result)}
                strokeWidth="1.8"
                strokeDasharray="3.5 2.2"
                strokeLinecap="round"
                markerEnd={`url(#${markerId}-${shot.result})`}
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

      {/* Zone de sélection en cours (ou dernière zone désignée) */}
      {!regrouping && selection && (selection.w > 0 || selection.h > 0) && (
        <rect
          className="tj-sel-rect"
          x={selection.x}
          y={selection.y}
          width={selection.w}
          height={selection.h}
        />
      )}

      {/* Tracé en cours : départ posé, aperçu jusqu'au curseur */}
      {start && (
        <g>
          <circle cx={start.x} cy={start.y} r="2.2" fill="var(--accent)" stroke="#151311" strokeWidth="0.4" />
          {hover && previewResult && (
            <path
              d={shotPath(start, hover, previewResult).d}
              fill="none"
              stroke={resultColor(previewResult)}
              strokeWidth="1.1"
              strokeDasharray="4 3"
              opacity="0.9"
            />
          )}
        </g>
      )}

      {/* 3e point (bloc-out ou contre rejoué) : segment attaquant → bloc posé, aperçu jusqu'au curseur */}
      {blockOutPending && (() => {
        const pendingResult = blockOutPending.result || 'block_out';
        const pendingColor = resultColor(pendingResult);
        return (
          <g pointerEvents="none">
            <path
              d={shotPath(blockOutPending.start, blockOutPending.via, pendingResult).d}
              fill="none"
              stroke={pendingColor}
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <circle cx={blockOutPending.start.x} cy={blockOutPending.start.y} r="1.6" fill={pendingColor} />
            <circle
              cx={blockOutPending.via.x}
              cy={blockOutPending.via.y}
              r="2.1"
              fill={pendingColor}
              stroke="#151311"
              strokeWidth="0.45"
            />
            {hover && (
              <path
                d={shotPath(blockOutPending.via, hover, pendingResult).d}
                fill="none"
                stroke={pendingColor}
                strokeWidth="1.4"
                strokeDasharray="4 3"
                markerEnd={`url(#${markerId}-${pendingResult})`}
                opacity="0.95"
              />
            )}
          </g>
        );
      })()}
    </svg>
  );
}

/**
 * Carte d'un joueur : nom au-dessus du terrain, flèches de service / d'attaque.
 *
 * @param {Object} props
 * @param {{number:number,name:string,role:string}} props.player
 * @param {Array} props.shots - flèches du joueur pour le type de frappe courant
 * @param {'serve'|'attack'|'all'} props.kind
 * @param {{left:string,right:string}} props.teams - noms des deux camps
 * @param {(start:Object, end:Object, result:string|null) => void} [props.onComplete]
 * @param {Function} [props.onRemoveLast]
 * @param {(targetShots:Array, newStart:{x:number,y:number}) => void} [props.onRegroup]
 * @param {(targetShots:Array) => void} [props.onDeleteShots]
 * @param {boolean} [props.readOnly] - consultation : aucun nouveau tracé possible
 */
export default function TrajectoryCourt({
  player,
  shots = [],
  kind,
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
  // Zone désignée au glissement et indices sélectionnés sur ce terrain.
  const [selection, setSelection] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [dragging, setDragging] = useState(false);
  // Mode regroupement : activé au clic sur « Regrouper », attend un clic sur le terrain.
  const [regrouping, setRegrouping] = useState(false);
  const [regroupHover, setRegroupHover] = useState(null);

  const dragStateRef = useRef(null);
  const suppressNextClickRef = useRef(false);

  const canRegroup = typeof onRegroup === 'function';
  const canDelete = typeof onDeleteShots === 'function';

  // Garde uniquement les indices valides si la liste des flèches change.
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

  // Changer d'onglet (services ↔ attaque) ou de joueur réinitialise le tracé et la sélection.
  useEffect(() => {
    setStart(null);
    setHover(null);
    clearSelection();
  }, [kind, player?.number, clearSelection]);

  // Si toutes les flèches sélectionnées disparaissent (filtre / annulation), on sort du mode regroupement.
  useEffect(() => {
    if (regrouping && selectedIndexes.length === 0) {
      setRegrouping(false);
      setRegroupHover(null);
    }
  }, [regrouping, selectedIndexes.length]);

  // Échap annule d'abord le tracé en cours, puis le choix du point de regroupement, puis la sélection.
  // Suppr / Retour arrière supprime les flèches sélectionnées (hors champ de saisie).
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
    const result = landingResult(point);
    setStart(null);
    setHover(null);
    onComplete(from, point, result);
  };

  const handleCourtMove = (point) => {
    if (regrouping) {
      setRegroupHover(point);
      return;
    }
    if (!readOnly && (start || blockOutPending)) {
      setHover(point);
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

    // 0. 3e point du bloc-out : où la balle est partie après avoir touché le bloc.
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

    // 3. Mode annotation : clic direct sur une flèche (hors tracé en cours) = sélection/désélection,
    // clic à vide quand une sélection est active = efface la sélection.
    if (!start && hitIdx !== null) {
      toggleShotIndex(hitIdx);
      return;
    }
    if (!start && selectedIndexes.length > 0) {
      clearSelection();
      return;
    }

    // 4. Tracé normal d'une nouvelle flèche en 2 clics.
    handlePick(point);
  };

  // Compteurs du bas : ceux de la sélection quand des flèches sont désignées,
  // sinon ceux de toutes les flèches du terrain.
  const countedShots = useMemo(
    () => selectedShots(shots, selectedIndexes),
    [shots, selectedIndexes]
  );
  const counts = countByResult(countedShots);

  const canSelectShots = shots.length > 0 && !start && !regrouping && !blockOutPending;
  const canClickShots = canSelectShots;

  const courtProps = {
    teams,
    shots,
    start: readOnly ? null : start,
    hover: readOnly ? null : hover,
    blockOutPending: readOnly ? null : blockOutPending,
    regrouping,
    regroupHover,
    selection,
    selectedIndexes,
    dragging,
    canSelectShots,
    canClickShots,
    onCourtClick: handleCourtClick,
    onMove: handleCourtMove,
    onSelectStart: startSelection,
    onSelectMove: moveSelection,
    onSelectEnd: endSelection,
  };
  const playerName = player?.name || `N°${player?.number}`;

  const renderStatsBar = () => (
    <div className="tj-card-stats">
      {blockOutPending && (
        <>
          <span className="tj-regroup-prompt" style={{ color: resultColor(blockOutPending.result || 'block_out') }}>
            {resultLabel(blockOutPending.result || 'block_out')} : cliquez où la balle est partie après le bloc
          </span>
          {typeof onCancelBlockOut === 'function' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setHover(null);
                onCancelBlockOut();
              }}
              title="Annuler le bloc-out (Échap)"
            >
              Annuler
            </button>
          )}
        </>
      )}

      {!blockOutPending && shots.length === 0 && (
        <span className="tj-hint">
          {readOnly ? 'Aucune flèche pour ce joueur.' : '1er clic : départ · 2e clic : arrivée.'}
        </span>
      )}

      {!blockOutPending && shots.length > 0 && selectedIndexes.length === 0 && !start && (
        <span className="tj-hint">
          {readOnly
            ? 'Glissez sur le terrain (ou cliquez sur une flèche) pour sélectionner.'
            : '1er clic : départ · 2e clic : arrivée · Cliquez sur une flèche (ou glissez) pour sélectionner.'}
        </span>
      )}

      {regrouping && selectedIndexes.length > 0 && (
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

      {!regrouping && selectedIndexes.length > 0 && (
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

      {TRAJECTORY_RESULTS.filter((r) => counts[r.id] > 0).map((r) => (
        <span key={r.id} className="tj-chip" style={{ borderColor: r.color, color: r.color }}>
          {r.short} {counts[r.id]}
        </span>
      ))}
    </div>
  );

  return (
    <div
      className={`tj-card tj-kind-${kind} ${start || regrouping ? 'drawing' : ''}${readOnly ? ' readonly selectable' : ''}`}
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

      <CourtSvg markerId={markerId} kind={kind} className={start ? 'drawing' : ''} {...courtProps} />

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
                {readOnly
                  ? canRegroup || canDelete
                    ? 'Glissez sur le terrain (ou cliquez sur une flèche) pour sélectionner une ou plusieurs flèches, puis utilisez « Regrouper » (pour choisir un départ commun) ou « Supprimer ».'
                    : 'Consultation : glissez sur le terrain pour désigner une zone — les flèches concernées passent en violet et les compteurs du bas se limitent à cette sélection.'
                  : '1er clic : point de départ · 2e clic : point d’arrivée. Glissez sur le terrain (ou Maj+clic sur une flèche) pour sélectionner une ou des flèches afin de les regrouper ou les supprimer.'}
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
