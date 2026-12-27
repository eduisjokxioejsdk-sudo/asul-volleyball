import React, { useId, useRef } from 'react';
import {
  ATTACK,
  FREE,
  LEFT_X,
  M,
  NET_X,
  RIGHT_X,
  U,
  ZONE_CELLS,
  xyFrom,
} from '../../../utils/courtGeometry';
import { CLICK_SCOUT_VIEWBOX, CLICK_SCOUT_VIEWBOX_STR } from '../utils/worldPositions';

const ROLE_STYLES = {
  setter: { stroke: '#38bdf8', badge: 'P', fill: '#0c2742' },
  opposite: { stroke: '#f59e0b', badge: 'Pt', fill: '#332007' },
  outside: { stroke: '#34d399', badge: 'R4', fill: '#092e22' },
  middle: { stroke: '#c084fc', badge: 'C', fill: '#28133d' },
  libero: { stroke: '#fb7185', badge: 'L', fill: '#3b0f1d' },
  universal: { stroke: '#94a3b8', badge: 'J', fill: '#1e293b' },
};

const REC_PALETTE = [
  { code: '#', sub: 'S-', label: 'Parfaite', bg: 'bg-emerald-500 text-slate-950 border-emerald-200' },
  { code: '+', sub: 'S0', label: 'Positive', bg: 'bg-teal-400 text-slate-950 border-teal-100' },
  { code: '!', sub: 'S!', label: '3 mètres', bg: 'bg-sky-400 text-slate-950 border-sky-100' },
  { code: '-', sub: 'S+', label: 'Négative', bg: 'bg-amber-400 text-slate-950 border-amber-100' },
  { code: '/', sub: 'S+', label: 'Overpass', bg: 'bg-orange-500 text-white border-orange-200' },
  { code: '=', sub: 'S# ACE', label: 'Ace subi', bg: 'bg-rose-600 text-white border-rose-200' },
];

const ATT_PALETTE_IN = [
  { code: '#', label: 'Point', bg: 'bg-emerald-500 text-slate-950 border-emerald-200' },
  { code: '+', label: 'Déf. dur', bg: 'bg-sky-400 text-slate-950 border-sky-100' },
  { code: '0', label: 'En jeu', bg: 'bg-amber-400 text-slate-950 border-amber-100' },
  { code: '/', label: 'Contré', bg: 'bg-rose-500 text-white border-rose-200' },
  { code: '=', label: 'Faute', bg: 'bg-red-700 text-white border-red-300' },
];

const ATT_PALETTE_OUT = [
  { code: '=', label: 'Faute (Out)', bg: 'bg-red-600 text-white border-red-200' },
  { code: '#', label: 'Bloc-out', bg: 'bg-emerald-500 text-slate-950 border-emerald-200' },
  { code: '+', label: 'Sauvé +', bg: 'bg-sky-500 text-slate-950 border-sky-200' },
  { code: '0', label: 'En jeu', bg: 'bg-amber-400 text-slate-950 border-amber-100' },
];

const ATT_PALETTE_NET = [
  { code: '=', label: 'Filet / Faute', bg: 'bg-red-600 text-white border-red-200' },
  { code: '/', label: 'Contré', bg: 'bg-rose-500 text-white border-rose-200' },
  { code: '0', label: 'Rejoué', bg: 'bg-amber-400 text-slate-950 border-amber-100' },
  { code: '#', label: 'Point', bg: 'bg-emerald-500 text-slate-950 border-emerald-200' },
];

/** Convertit un événement souris/tactile en coordonnées SVG du terrain Click & Scout. */
function eventToSvgPoint(svgEl, event) {
  if (!svgEl) return null;
  const rect = svgEl.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const clientX = event.touches?.[0]?.clientX ?? event.changedTouches?.[0]?.clientX ?? event.clientX;
  const clientY = event.touches?.[0]?.clientY ?? event.changedTouches?.[0]?.clientY ?? event.clientY;
  if (clientX == null || clientY == null) return null;

  // Respecte preserveAspectRatio="xMidYMid meet"
  const vb = CLICK_SCOUT_VIEWBOX;
  const scale = Math.min(rect.width / vb.w, rect.height / vb.h);
  const drawnW = vb.w * scale;
  const drawnH = vb.h * scale;
  const offsetX = rect.left + (rect.width - drawnW) / 2;
  const offsetY = rect.top + (rect.height - drawnH) / 2;

  const x = vb.x + (clientX - offsetX) / scale;
  const y = vb.y + (clientY - offsetY) / scale;
  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
  };
}

/** Convertit un point SVG en position % dans le conteneur pour placer la palette flottante sans débordement. */
function svgPointToOverlayPct(point) {
  if (!point) return { left: '50%', top: '50%' };
  const vb = CLICK_SCOUT_VIEWBOX;
  const rawX = ((point.x - vb.x) / vb.w) * 100;
  const rawY = ((point.y - vb.y) / vb.h) * 100;
  const clampedX = Math.max(18, Math.min(82, rawX));
  const clampedY = rawY > 62 ? Math.max(16, rawY - 18) : Math.min(84, rawY + 14);
  return { left: `${clampedX}%`, top: `${clampedY}%` };
}

export default function ClickAndScoutCourt({
  viewModel,
  homeName = 'Notre équipe',
  awayName = 'Adversaire',
  courtFlipped = false,
  selectedAttacker = null,
  attackOriginOverride = null,
  pendingServe = null, // { impactPoint, receiverToken }
  pendingAttack = null, // { attacker, startPoint, endPoint, zoneKind: 'in' | 'out' | 'net' }
  lastTrajectory = null, // { start, end, color, label, dashed }
  onCourtPointTap,
  onPlayerTokenTap,
  onChooseReceptionEval,
  onChooseAttackEval,
  onQuickUntouchedAce,
  onCancelPending,
}) {
  const svgRef = useRef(null);
  const markerId = `csc-${useId().replace(/:/g, '')}`;

  const { isPreServe, serverCtx, homeTokens = [], awayTokens = [] } = viewModel || {};
  const leftTeamKey = courtFlipped ? 'away' : 'home';
  const rightTeamKey = courtFlipped ? 'home' : 'away';
  const leftTeamName = leftTeamKey === 'home' ? homeName : awayName;
  const rightTeamName = rightTeamKey === 'home' ? homeName : awayName;

  const serveSide = serverCtx?.serveCourtSide || 'left';
  const receiveSide = serverCtx?.receiveCourtSide || 'right';

  const activeAttackStart =
    pendingAttack?.startPoint ||
    attackOriginOverride ||
    selectedAttacker?.attackOrigin ||
    null;

  const handleSvgPointerUp = (event) => {
    if (event.button != null && event.button !== 0) return;
    // Ignore si le clic provient d'un jeton joueur (géré par onPlayerTokenTap)
    if (event.target?.closest?.('[data-player-token="true"]')) return;
    const pt = eventToSvgPoint(svgRef.current, event);
    if (!pt) return;
    onCourtPointTap?.(pt);
  };

  const renderToken = (token) => {
    if (!token?.number) return null;
    const style = ROLE_STYLES[token.role] || ROLE_STYLES.universal;
    const isHome = token.teamKey === 'home';
    const isSelectedAttacker =
      selectedAttacker &&
      selectedAttacker.teamKey === token.teamKey &&
      Number(selectedAttacker.number) === Number(token.number);
    const isSelectedReceiver =
      pendingServe?.receiverToken &&
      pendingServe.receiverToken.teamKey === token.teamKey &&
      Number(pendingServe.receiverToken.number) === Number(token.number);

    const isHighlighted = token.isServer || isSelectedAttacker || isSelectedReceiver;
    const radius = token.isPrimaryReceiver && isPreServe ? 8.0 : 7.3;

    return (
      <g
        key={`${token.teamKey}-${token.position}-${token.number}`}
        data-player-token="true"
        className="cursor-pointer select-none"
        onPointerUp={(event) => {
          event.stopPropagation();
          const pt = eventToSvgPoint(svgRef.current, event) || { x: token.x, y: token.y };
          onPlayerTokenTap?.(token, pt);
        }}
      >
        {/* Grande zone de contact tactile (doigt sur tablette) */}
        <circle cx={token.x} cy={token.y} r={10.8} fill="transparent" />

        {/* Halo actif (Serveur, Attaquant sélectionné ou Réceptionneur sélectionné) */}
        {isHighlighted && (
          <circle
            cx={token.x}
            cy={token.y}
            r={radius + 2.7}
            fill={
              isSelectedAttacker
                ? 'rgba(245, 158, 11, 0.28)'
                : isSelectedReceiver
                  ? 'rgba(16, 185, 129, 0.30)'
                  : 'rgba(250, 204, 21, 0.22)'
            }
            stroke={isSelectedAttacker ? '#fbbf24' : isSelectedReceiver ? '#34d399' : '#fde047'}
            strokeWidth="1.5"
          />
        )}

        {/* Anneau discret sur les 3 réceptionneurs prioritaires avant le service */}
        {!isHighlighted && isPreServe && token.isPrimaryReceiver && (
          <circle
            cx={token.x}
            cy={token.y}
            r={radius + 1.6}
            fill="none"
            stroke="rgba(52, 211, 153, 0.45)"
            strokeWidth="0.9"
            strokeDasharray="2.2 1.6"
          />
        )}

        {/* Jeton rond principal avec numéro du joueur */}
        <circle
          cx={token.x}
          cy={token.y}
          r={radius}
          fill={isHome ? '#0f172a' : '#172554'}
          stroke={isHome ? style.stroke : '#60a5fa'}
          strokeWidth={token.isLibero ? '1.9' : '1.6'}
          strokeDasharray={token.isLibero ? '2.4 1.4' : undefined}
        />

        {/* Bandeau interne couleur de rôle */}
        <circle
          cx={token.x}
          cy={token.y}
          r={radius - 1.5}
          fill={style.fill}
          fillOpacity="0.65"
        />

        {/* Numéro du joueur */}
        <text
          x={token.x}
          y={token.y + 3.0}
          textAnchor="middle"
          fontSize="8.6"
          fontWeight="900"
          fontFamily="ui-monospace, Consolas, monospace"
          fill="#f8fafc"
          pointerEvents="none"
        >
          {token.number}
        </text>

        {/* Micro-badge rôle + poste */}
        <rect
          x={token.x - 5.8}
          y={token.y + radius - 1.2}
          width="11.6"
          height="4.4"
          fill="#020617"
          stroke={style.stroke}
          strokeWidth="0.45"
          pointerEvents="none"
        />
        <text
          x={token.x}
          y={token.y + radius + 2.1}
          textAnchor="middle"
          fontSize="3.1"
          fontWeight="900"
          fill={style.stroke}
          pointerEvents="none"
        >
          {style.badge}
        </text>

        <title>
          {`${isHome ? homeName : awayName} · #${token.number} ${token.first || ''} ${token.name || ''} (${token.position} · ${style.badge})`}
        </title>
      </g>
    );
  };

  const depthHeight = M * U; // 90

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-slate-950 select-none">
      <svg
        ref={svgRef}
        viewBox={CLICK_SCOUT_VIEWBOX_STR}
        preserveAspectRatio="xMidYMid meet"
        onPointerUp={handleSvgPointerUp}
        className="h-full w-full max-h-full touch-none"
        role="img"
        aria-label={`Terrain Click & Scout — ${leftTeamName} contre ${rightTeamName}`}
      >
        <defs>
          <marker
            id={`${markerId}-serve`}
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="4.2"
            markerHeight="4.2"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 8 4 L 0 8 z" fill="#38bdf8" />
          </marker>
          <marker
            id={`${markerId}-attack`}
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="4.2"
            markerHeight="4.2"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 8 4 L 0 8 z" fill="#fbbf24" />
          </marker>
          <marker
            id={`${markerId}-last`}
            viewBox="0 0 8 8"
            refX="6.5"
            refY="4"
            markerWidth="4"
            markerHeight="4"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 8 4 L 0 8 z" fill={lastTrajectory?.color || '#34d399'} />
          </marker>
        </defs>

        {/* Zone hors-limites (OUT) tout autour du terrain */}
        <rect
          x={CLICK_SCOUT_VIEWBOX.x}
          y={CLICK_SCOUT_VIEWBOX.y}
          width={CLICK_SCOUT_VIEWBOX.w}
          height={CLICK_SCOUT_VIEWBOX.h}
          fill="#07101f"
        />

        {/* Zone de service GAUCHE (derrière la ligne de fond gauche) */}
        <rect
          x={LEFT_X - 24}
          y={FREE}
          width={23.4}
          height={depthHeight}
          fill={
            isPreServe && serveSide === 'left'
              ? serverCtx?.hasMemorizedServe
                ? 'rgba(56, 189, 248, 0.10)'
                : 'rgba(250, 204, 21, 0.18)'
              : 'rgba(30, 41, 59, 0.25)'
          }
          stroke={
            isPreServe && serveSide === 'left'
              ? serverCtx?.hasMemorizedServe
                ? '#38bdf8'
                : '#facc15'
              : '#1e293b'
          }
          strokeWidth={isPreServe && serveSide === 'left' ? '0.8' : '0.4'}
          strokeDasharray="2.5 1.8"
        />
        {isPreServe && serveSide === 'left' && (
          <text
            x={LEFT_X - 12.5}
            y={FREE + depthHeight / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            transform={`rotate(-90 ${LEFT_X - 12.5} ${FREE + depthHeight / 2})`}
            fontSize="3.6"
            fontWeight="900"
            letterSpacing="1.2"
            fill={serverCtx?.hasMemorizedServe ? '#7dd3fc' : '#fde047'}
            opacity="0.85"
            pointerEvents="none"
          >
            {serverCtx?.hasMemorizedServe ? 'DÉPART SERVICE (OPT.)' : '1er CLIC : DÉPART SERVICE'}
          </text>
        )}

        {/* Zone de service DROITE (derrière la ligne de fond droite) */}
        <rect
          x={RIGHT_X + 0.6}
          y={FREE}
          width={23.4}
          height={depthHeight}
          fill={
            isPreServe && serveSide === 'right'
              ? serverCtx?.hasMemorizedServe
                ? 'rgba(56, 189, 248, 0.10)'
                : 'rgba(250, 204, 21, 0.18)'
              : 'rgba(30, 41, 59, 0.25)'
          }
          stroke={
            isPreServe && serveSide === 'right'
              ? serverCtx?.hasMemorizedServe
                ? '#38bdf8'
                : '#facc15'
              : '#1e293b'
          }
          strokeWidth={isPreServe && serveSide === 'right' ? '0.8' : '0.4'}
          strokeDasharray="2.5 1.8"
        />
        {isPreServe && serveSide === 'right' && (
          <text
            x={RIGHT_X + 12.5}
            y={FREE + depthHeight / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            transform={`rotate(90 ${RIGHT_X + 12.5} ${FREE + depthHeight / 2})`}
            fontSize="3.6"
            fontWeight="900"
            letterSpacing="1.2"
            fill={serverCtx?.hasMemorizedServe ? '#7dd3fc' : '#fde047'}
            opacity="0.85"
            pointerEvents="none"
          >
            {serverCtx?.hasMemorizedServe ? 'DÉPART SERVICE (OPT.)' : '1er CLIC : DÉPART SERVICE'}
          </text>
        )}

        {/* Moitié gauche du terrain (9 m × 9 m) */}
        <rect
          x={LEFT_X}
          y={FREE}
          width={NET_X - LEFT_X}
          height={depthHeight}
          fill={leftTeamKey === 'home' ? 'rgba(200, 161, 101, 0.11)' : 'rgba(37, 99, 235, 0.11)'}
        />

        {/* Moitié droite du terrain (9 m × 9 m) */}
        <rect
          x={NET_X}
          y={FREE}
          width={RIGHT_X - NET_X}
          height={depthHeight}
          fill={rightTeamKey === 'home' ? 'rgba(200, 161, 101, 0.11)' : 'rgba(37, 99, 235, 0.11)'}
        />

        {/* Surbrillance légère du camp cible attendu (réception ou cible d'attaque) */}
        {isPreServe && (
          <rect
            x={receiveSide === 'left' ? LEFT_X : NET_X}
            y={FREE}
            width={90}
            height={depthHeight}
            fill="rgba(16, 185, 129, 0.05)"
            pointerEvents="none"
          />
        )}
        {!isPreServe && selectedAttacker && (
          <rect
            x={selectedAttacker.courtSide === 'left' ? NET_X : LEFT_X}
            y={FREE}
            width={90}
            height={depthHeight}
            fill="rgba(251, 191, 36, 0.07)"
            pointerEvents="none"
          />
        )}

        {/* Grille discrète des 9 zones par camp */}
        <g stroke="#cbd5e1" strokeOpacity="0.13" strokeWidth="0.4" strokeDasharray="1.8 2.2" pointerEvents="none">
          <line x1={LEFT_X + 30} y1={FREE} x2={LEFT_X + 30} y2={FREE + depthHeight} />
          <line x1={RIGHT_X - 30} y1={FREE} x2={RIGHT_X - 30} y2={FREE + depthHeight} />
          <line x1={LEFT_X} y1={FREE + 30} x2={RIGHT_X} y2={FREE + 30} />
          <line x1={LEFT_X} y1={FREE + 60} x2={RIGHT_X} y2={FREE + 60} />
        </g>

        {/* Numéros de zones en filigrane (1..9) */}
        {['left', 'right'].map((side) =>
          Object.keys(ZONE_CELLS).map((zone) => {
            const [d, w] = ZONE_CELLS[zone];
            const pt = xyFrom(d, w, side);
            return (
              <text
                key={`${side}-z-${zone}`}
                x={pt.x}
                y={pt.y + 1.5}
                textAnchor="middle"
                fontSize="4.2"
                fontWeight="800"
                fill="#94a3b8"
                opacity="0.24"
                pointerEvents="none"
              >
                {zone}
              </text>
            );
          })
        )}

        {/* Lignes extérieures officielles 18 m × 9 m */}
        <rect
          x={LEFT_X}
          y={FREE}
          width={RIGHT_X - LEFT_X}
          height={depthHeight}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth="1.35"
          pointerEvents="none"
        />

        {/* Lignes des 3 mètres */}
        <line
          x1={NET_X - ATTACK}
          y1={FREE}
          x2={NET_X - ATTACK}
          y2={FREE + depthHeight}
          stroke="#cbd5e1"
          strokeWidth="0.9"
          opacity="0.85"
          pointerEvents="none"
        />
        <line
          x1={NET_X + ATTACK}
          y1={FREE}
          x2={NET_X + ATTACK}
          y2={FREE + depthHeight}
          stroke="#cbd5e1"
          strokeWidth="0.9"
          opacity="0.85"
          pointerEvents="none"
        />

        {/* Filet central vertical + poteaux */}
        <rect
          x={NET_X - 1.3}
          y={FREE - 4}
          width="2.6"
          height={depthHeight + 8}
          fill="rgba(251, 191, 36, 0.22)"
          pointerEvents="none"
        />
        <line
          x1={NET_X}
          y1={FREE - 4.5}
          x2={NET_X}
          y2={FREE + depthHeight + 4.5}
          stroke="#f8fafc"
          strokeWidth="1.15"
          pointerEvents="none"
        />
        <circle cx={NET_X} cy={FREE - 4.5} r="1.7" fill="#fbbf24" pointerEvents="none" />
        <circle cx={NET_X} cy={FREE + depthHeight + 4.5} r="1.7" fill="#fbbf24" pointerEvents="none" />

        {/* En-têtes des deux camps sur les bordures hautes */}
        <text
          x={LEFT_X + 2}
          y={FREE - 3.5}
          textAnchor="start"
          fontSize="4.8"
          fontWeight="900"
          fill={leftTeamKey === 'home' ? '#fcd34d' : '#93c5fd'}
          pointerEvents="none"
        >
          {leftTeamName.toUpperCase()}
        </text>
        <text
          x={RIGHT_X - 2}
          y={FREE - 3.5}
          textAnchor="end"
          fontSize="4.8"
          fontWeight="900"
          fill={rightTeamKey === 'home' ? '#fcd34d' : '#93c5fd'}
          pointerEvents="none"
        >
          {rightTeamName.toUpperCase()}
        </text>

        {/* Mention OUT discrète dans les marges */}
        <text
          x={NET_X}
          y={FREE + depthHeight + 8.5}
          textAnchor="middle"
          fontSize="3.3"
          fontWeight="800"
          letterSpacing="1.6"
          fill="#64748b"
          opacity="0.65"
          pointerEvents="none"
        >
          ZONE HORS-LIMITES (OUT)
        </text>

        {/* Dernière flèche enregistrée (repère visuel fugace / discret) */}
        {lastTrajectory?.start && lastTrajectory?.end && !pendingServe && !pendingAttack && !selectedAttacker && (
          <g opacity="0.38" pointerEvents="none">
            <line
              x1={lastTrajectory.start.x}
              y1={lastTrajectory.start.y}
              x2={lastTrajectory.end.x}
              y2={lastTrajectory.end.y}
              stroke={lastTrajectory.color || '#34d399'}
              strokeWidth="1.5"
              strokeDasharray={lastTrajectory.dashed ? '3.2 2.2' : undefined}
              markerEnd={`url(#${markerId}-last)`}
            />
            <circle cx={lastTrajectory.end.x} cy={lastTrajectory.end.y} r="1.6" fill={lastTrajectory.color || '#34d399'} />
          </g>
        )}

        {/* Marqueur du point de départ de service mémorisé */}
        {isPreServe && serverCtx?.startSvg && (
          <g pointerEvents="none">
            <circle
              cx={serverCtx.startSvg.x}
              cy={serverCtx.startSvg.y}
              r="2.8"
              fill="none"
              stroke={serverCtx.hasMemorizedServe ? '#38bdf8' : '#fde047'}
              strokeWidth="0.9"
              strokeDasharray={serverCtx.hasMemorizedServe ? undefined : '1.8 1.2'}
            />
          </g>
        )}

        {/* Tracé en direct du service (quand l'impact a été cliqué sur le terrain) */}
        {isPreServe && pendingServe?.impactPoint && serverCtx?.startSvg && (
          <g pointerEvents="none">
            <line
              x1={serverCtx.startSvg.x}
              y1={serverCtx.startSvg.y}
              x2={pendingServe.impactPoint.x}
              y2={pendingServe.impactPoint.y}
              stroke="#38bdf8"
              strokeWidth="2.1"
              strokeDasharray={serverCtx.serveType === 'float' ? '3.4 2.2' : undefined}
              markerEnd={`url(#${markerId}-serve)`}
            />
            <circle
              cx={pendingServe.impactPoint.x}
              cy={pendingServe.impactPoint.y}
              r="2.4"
              fill="#38bdf8"
              stroke="#020617"
              strokeWidth="0.6"
            />
          </g>
        )}

        {/* Marqueur du point de départ d'attaque fixe dès qu'un attaquant est cliqué */}
        {!isPreServe && activeAttackStart && (
          <g pointerEvents="none">
            <circle
              cx={activeAttackStart.x}
              cy={activeAttackStart.y}
              r="3.2"
              fill="rgba(251, 191, 36, 0.28)"
              stroke="#fbbf24"
              strokeWidth="1.1"
            />
            <circle cx={activeAttackStart.x} cy={activeAttackStart.y} r="1.4" fill="#fbbf24" />
            {pendingAttack?.endPoint && (
              <>
                <line
                  x1={activeAttackStart.x}
                  y1={activeAttackStart.y}
                  x2={pendingAttack.endPoint.x}
                  y2={pendingAttack.endPoint.y}
                  stroke="#fbbf24"
                  strokeWidth="2.2"
                  markerEnd={`url(#${markerId}-attack)`}
                />
                <circle
                  cx={pendingAttack.endPoint.x}
                  cy={pendingAttack.endPoint.y}
                  r="2.5"
                  fill="#fbbf24"
                  stroke="#020617"
                  strokeWidth="0.6"
                />
              </>
            )}
          </g>
        )}

        {/* Les 12 jetons joueurs (6 domicile + 6 adversaire) */}
        {homeTokens.map(renderToken)}
        {awayTokens.map(renderToken)}
      </svg>

      {/* Overlay 1 : Impact de service posé sur le terrain, en attente du clic sur le rond du réceptionneur (ou Ace sans touche) */}
      {isPreServe && pendingServe?.impactPoint && !pendingServe?.receiverToken && (
        <div
          style={svgPointToOverlayPct(pendingServe.impactPoint)}
          className="absolute z-30 -translate-x-1/2 -translate-y-1/2 border-2 border-sky-400 bg-slate-950/95 p-2 shadow-2xl"
        >
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <span className="text-[11px] font-black uppercase tracking-wide text-sky-300">
              Touchez le rond du réceptionneur
            </span>
            <button
              type="button"
              onClick={onCancelPending}
              className="border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-black text-slate-300 hover:bg-slate-800"
            >
              ✕
            </button>
          </div>
          <button
            type="button"
            onClick={onQuickUntouchedAce}
            className="w-full border border-rose-300 bg-rose-600 px-3 py-2 text-xs font-black text-white hover:bg-rose-500 active:scale-95"
          >
            ACE SANS TOUCHE (S# / R=)
          </button>
        </div>
      )}

      {/* Overlay 2 : Palette flottante de notation RÉCEPTION (qui note aussi le SERVICE automatiquement) */}
      {isPreServe && pendingServe?.receiverToken && (
        <div
          style={svgPointToOverlayPct(pendingServe.impactPoint || pendingServe.receiverToken)}
          className="absolute z-30 -translate-x-1/2 -translate-y-1/2 border-2 border-emerald-400 bg-slate-950/95 p-2 shadow-2xl"
        >
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <span className="text-[11px] font-black uppercase text-emerald-200">
              Récep #{pendingServe.receiverToken.number} · Service #{serverCtx?.serverNum}
            </span>
            <button
              type="button"
              onClick={onCancelPending}
              className="border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-black text-slate-300 hover:bg-slate-800"
            >
              ✕
            </button>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {REC_PALETTE.map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => onChooseReceptionEval?.(item.code)}
                className={`flex min-w-[54px] flex-col items-center justify-center border px-2 py-2 transition active:scale-95 ${item.bg}`}
              >
                <span className="font-mono text-lg font-black leading-none">{item.code}</span>
                <span className="mt-0.5 text-[9px] font-black uppercase leading-none opacity-90">
                  {item.label}
                </span>
                <span className="mt-0.5 font-mono text-[8px] font-bold opacity-75">
                  → {item.sub}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Overlay 3 : Palette flottante de notation ATTAQUE à l'impact */}
      {!isPreServe && pendingAttack?.endPoint && (
        <div
          style={svgPointToOverlayPct(pendingAttack.endPoint)}
          className="absolute z-30 -translate-x-1/2 -translate-y-1/2 border-2 border-amber-400 bg-slate-950/95 p-2 shadow-2xl"
        >
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <span className="text-[11px] font-black uppercase text-amber-200">
              Attaque #{pendingAttack.attacker?.number} ({pendingAttack.attacker?.attackOriginLabel || 'Aile'})
              {pendingAttack.zoneKind === 'out'
                ? ' · HORS LIMITES'
                : pendingAttack.zoneKind === 'net'
                  ? ' · FILET / CONTRE'
                  : ''}
            </span>
            <button
              type="button"
              onClick={onCancelPending}
              className="border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-black text-slate-300 hover:bg-slate-800"
            >
              ✕
            </button>
          </div>
          <div className="flex gap-1.5">
            {(pendingAttack.zoneKind === 'out'
              ? ATT_PALETTE_OUT
              : pendingAttack.zoneKind === 'net'
                ? ATT_PALETTE_NET
                : ATT_PALETTE_IN
            ).map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => onChooseAttackEval?.(item.code)}
                className={`flex min-w-[58px] flex-col items-center justify-center border px-2.5 py-2 transition active:scale-95 ${item.bg}`}
              >
                <span className="font-mono text-lg font-black leading-none">{item.code}</span>
                <span className="mt-1 text-[9px] font-black uppercase leading-none">
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
