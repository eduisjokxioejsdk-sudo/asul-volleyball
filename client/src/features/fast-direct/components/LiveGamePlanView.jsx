import React, { useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crosshair,
  ExternalLink,
  Save,
  ShieldAlert,
  Target,
  X,
} from 'lucide-react';
import { trajectoryAPI } from '../../../services/api';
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
import { resultColor, shotToRow } from '../../../utils/trajectory';
import { updatePlayerGamePlanExpectation } from '../utils/clickScoutEngine';
import {
  availableSets,
  buildLiveOpponentGamePlan,
  extractTrajectoryShots,
  roleLabel,
} from '../utils/liveModel';
import { ROTATION_CYCLE } from '../utils/worldPositions';

const CONE_LABELS = {
  cross: 'Diago',
  line: 'Ligne',
  cut: 'Cut',
  middle: 'Centre',
};

const SERVE_ZONE_LABELS = {
  '5': 'Zone 5',
  '6': 'Zone 6',
  '1': 'Zone 1',
  short: 'Court (Av/3m)',
};

const CHECK_BADGES = {
  confirmed: {
    label: 'PLAN CONFIRMÉ',
    cls: 'border-emerald-400 bg-emerald-500/20 text-emerald-200',
    Icon: CheckCircle2,
  },
  deviation: {
    label: 'DÉVIATION',
    cls: 'border-rose-400 bg-rose-500/25 text-rose-100',
    Icon: AlertTriangle,
  },
  mixed: {
    label: 'PARTAGÉ',
    cls: 'border-amber-400 bg-amber-500/20 text-amber-100',
    Icon: Clock,
  },
  pending: {
    label: 'ÉCHANTILLON < 3',
    cls: 'border-slate-600 bg-slate-800 text-slate-300',
    Icon: Clock,
  },
};

/** Mini-terrain horizontal affichant les flèches canoniques (tireur à gauche → cible à droite). */
function MiniTrajectoryCourt({ shots = [], kind = 'attack', title = '' }) {
  const markerId = `mgp-${useId().replace(/:/g, '')}`;
  const depthH = M * U; // 90

  return (
    <div className="border border-slate-800 bg-slate-950 p-1.5">
      <div className="mb-1 flex items-center justify-between text-[10px] font-black uppercase">
        <span className={kind === 'serve' ? 'text-sky-300' : 'text-amber-300'}>{title}</span>
        <span className="font-mono text-slate-400">{shots.length} flèche{shots.length > 1 ? 's' : ''}</span>
      </div>
      <svg
        viewBox="-16 -6 222 112"
        preserveAspectRatio="xMidYMid meet"
        className="h-32 w-full bg-[#07101f]"
        role="img"
        aria-label={title}
      >
        <defs>
          {['#', '+', '!', '0', '-', '/', '='].map((code, idx) => (
            <marker
              key={idx}
              id={`${markerId}-m-${idx}`}
              viewBox="0 0 8 8"
              refX="6.4"
              refY="4"
              markerWidth="3.8"
              markerHeight="3.8"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 8 4 L 0 8 z" fill={resultColor(code, kind)} />
            </marker>
          ))}
        </defs>

        {/* Camp tireur (gauche) & Camp cible (droite) */}
        <rect x={LEFT_X} y={FREE} width={90} height={depthH} fill="rgba(59, 130, 246, 0.08)" />
        <rect x={NET_X} y={FREE} width={90} height={depthH} fill="rgba(200, 161, 101, 0.09)" />

        {/* Grilles des zones côté cible */}
        <g stroke="#94a3b8" strokeOpacity="0.16" strokeWidth="0.4" strokeDasharray="1.8 2">
          <line x1={RIGHT_X - 30} y1={FREE} x2={RIGHT_X - 30} y2={FREE + depthH} />
          <line x1={NET_X} y1={FREE + 30} x2={RIGHT_X} y2={FREE + 30} />
          <line x1={NET_X} y1={FREE + 60} x2={RIGHT_X} y2={FREE + 60} />
        </g>

        {/* Numéros de zones côté cible (droite) */}
        {Object.keys(ZONE_CELLS).map((z) => {
          const [d, w] = ZONE_CELLS[z];
          const pt = xyFrom(d, w, 'right');
          return (
            <text
              key={z}
              x={pt.x}
              y={pt.y + 1.6}
              textAnchor="middle"
              fontSize="4.6"
              fontWeight="800"
              fill="#94a3b8"
              opacity="0.32"
            >
              {z}
            </text>
          );
        })}

        {/* Lignes extérieures + 3m + filet */}
        <rect
          x={LEFT_X}
          y={FREE}
          width={RIGHT_X - LEFT_X}
          height={depthH}
          fill="none"
          stroke="#cbd5e1"
          strokeWidth="1.2"
        />
        <line x1={NET_X - ATTACK} y1={FREE} x2={NET_X - ATTACK} y2={FREE + depthH} stroke="#94a3b8" strokeWidth="0.7" />
        <line x1={NET_X + ATTACK} y1={FREE} x2={NET_X + ATTACK} y2={FREE + depthH} stroke="#94a3b8" strokeWidth="0.7" />
        <line x1={NET_X} y1={FREE - 3} x2={NET_X} y2={FREE + depthH + 3} stroke="#fbbf24" strokeWidth="1.2" />

        {/* Flèches enregistrées */}
        {shots.map((shot, idx) => {
          const codes = ['#', '+', '!', '0', '-', '/', '='];
          const mIdx = Math.max(0, codes.indexOf(shot.result));
          const col = resultColor(shot.result, kind);
          const isFloat = kind === 'serve' && shot.serve_type === 'float';
          return (
            <g key={shot.id || idx}>
              <line
                x1={shot.start.x}
                y1={shot.start.y}
                x2={shot.end.x}
                y2={shot.end.y}
                stroke={col}
                strokeWidth="1.7"
                strokeDasharray={isFloat ? '3.2 2.2' : undefined}
                markerEnd={`url(#${markerId}-m-${mIdx})`}
                opacity="0.92"
              />
              <circle cx={shot.start.x} cy={shot.start.y} r="1.4" fill={col} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function pct(part, total) {
  return total > 0 ? `${Math.round((part / total) * 100)}%` : '—';
}

export default function LiveGamePlanView({
  statsState,
  onUpdateState = null,
  homeTeam = null,
  awayTeam = null,
  session = null,
  readOnly = false,
  onCloseDrawer = null,
}) {
  const sets = useMemo(() => availableSets(statsState), [statsState]);
  const [setFilter, setSetFilter] = useState('all');
  const [phaseFilter, setPhaseFilter] = useState('all');
  const [rotationFilter, setRotationFilter] = useState('all');
  const [attackSlotFilter, setAttackSlotFilter] = useState('all');
  const [exportStatus, setExportStatus] = useState(null);
  const [exporting, setExporting] = useState(false);

  const curAwayRot = statsState?.clickScout?.awaySetterPos || 'P1';

  const plan = useMemo(
    () =>
      buildLiveOpponentGamePlan({
        statsState,
        homeTeam,
        awayTeam,
        setFilter: setFilter === 'all' ? 'all' : Number(setFilter),
        phaseFilter,
        rotationFilter,
      }),
    [awayTeam, homeTeam, phaseFilter, rotationFilter, setFilter, statsState]
  );

  const allMatchShots = useMemo(() => extractTrajectoryShots(statsState), [statsState]);

  const handleExpectationChange = (playerNum, patch) => {
    if (readOnly || !onUpdateState) return;
    onUpdateState((prev) => updatePlayerGamePlanExpectation(prev, playerNum, patch));
  };

  const handleExportToTrajectories = async () => {
    if (!allMatchShots.length || exporting) return;
    setExporting(true);
    setExportStatus(null);
    try {
      let trajMatchId = statsState?.clickScout?.trajectoryMatchId || null;
      const title = `${plan.homeName} vs ${plan.awayName} · Direct ${statsState?.match?.date || ''}`.trim();
      if (!trajMatchId) {
        const created = await trajectoryAPI.create(
          title,
          session?.home_team_id || homeTeam?.id || null,
          session?.away_team_id || awayTeam?.id || null,
          null,
          'live_click_scout'
        );
        trajMatchId = created.data?.match?.id || created.data?.id || null;
        if (trajMatchId && onUpdateState && !readOnly) {
          onUpdateState((prev) => ({
            ...prev,
            clickScout: {
              ...(prev.clickScout || {}),
              trajectoryMatchId: trajMatchId,
            },
          }));
        }
      }
      if (!trajMatchId) throw new Error('Création de la fiche trajectoire impossible.');
      await trajectoryAPI.saveShots(trajMatchId, allMatchShots.map(shotToRow));
      setExportStatus({
        ok: true,
        trajId: trajMatchId,
        text: `${allMatchShots.length} trajectoires enregistrées dans le module Trajectoires.`,
      });
    } catch (err) {
      setExportStatus({
        ok: false,
        text: err?.response?.data?.error || err?.message || 'Échec de l’export Trajectoires.',
      });
    } finally {
      setExporting(false);
    }
  };

  // Alertes globales de confirmation / déviation du plan de jeu
  const globalChecks = useMemo(() => {
    const items = [];
    plan.players.forEach((p) => {
      (p.checks || []).forEach((chk) => {
        if (chk.status === 'confirmed' || chk.status === 'deviation') {
          items.push({ player: p, check: chk });
        }
      });
    });
    return items.sort((a, b) =>
      a.check.status === 'deviation' && b.check.status !== 'deviation' ? -1 : 1
    );
  }, [plan.players]);

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto bg-slate-950 p-3 text-slate-100">
      {/* EN-TÊTE + FILTRES + EXPORT TRAJECTOIRES */}
      <header className="flex flex-wrap items-center justify-between gap-2 border border-slate-800 bg-slate-900 p-3">
        <div className="flex items-center gap-2.5">
          <Target className="h-5 w-5 text-emerald-400" />
          <div>
            <h2 className="text-base font-black uppercase text-white">
              Confirmation du Plan de Jeu · {plan.awayName}
            </h2>
            <p className="text-[11px] font-semibold text-slate-400">
              {plan.totalAttackShots} trajectoires d’attaque · {plan.totalServeShots} trajectoires de service adverses
              {' · '}Rotation adverse actuelle : <strong className="text-sky-300">{curAwayRot}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!readOnly && allMatchShots.length > 0 && (
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportToTrajectories}
              className="flex h-8 items-center gap-1.5 border border-sky-400/60 bg-sky-500/20 px-3 text-[11px] font-black uppercase text-sky-100 hover:bg-sky-500/30 disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              {exporting ? 'Export…' : `Exporter vers Trajectoires (${allMatchShots.length})`}
            </button>
          )}

          {onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              className="flex h-8 items-center gap-1 border border-amber-300 bg-amber-400 px-3 text-xs font-black uppercase text-slate-950"
            >
              <X className="h-4 w-4" />
              Retour au terrain
            </button>
          )}
        </div>
      </header>

      {exportStatus && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border px-3 py-2 text-xs font-bold ${
            exportStatus.ok
              ? 'border-emerald-400/60 bg-emerald-950/60 text-emerald-100'
              : 'border-rose-400/60 bg-rose-950/60 text-rose-100'
          }`}
        >
          <span>{exportStatus.text}</span>
          {exportStatus.ok && exportStatus.trajId && (
            <a
              href={`/trajectories/${exportStatus.trajId}/consult`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 border border-emerald-300 bg-emerald-500 px-2.5 py-1 text-[11px] font-black text-slate-950"
            >
              Ouvrir la fiche <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {/* BARRE DE FILTRES TACTIQUES */}
      <div className="flex flex-wrap items-center gap-3 border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs">
        <div className="flex items-center gap-1">
          <span className="text-[10px] font-black uppercase text-slate-400">Set :</span>
          <button
            type="button"
            onClick={() => setSetFilter('all')}
            className={`h-7 border px-2 text-[11px] font-black ${
              setFilter === 'all'
                ? 'border-amber-300 bg-amber-400 text-slate-950'
                : 'border-slate-700 bg-slate-950 text-slate-300'
            }`}
          >
            Match
          </button>
          {sets.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSetFilter(String(s))}
              className={`h-7 border px-2 text-[11px] font-black ${
                setFilter === String(s)
                  ? 'border-amber-300 bg-amber-400 text-slate-950'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              S{s}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <span className="text-[10px] font-black uppercase text-slate-400">Phase :</span>
          {[
            { id: 'all', label: 'Toutes' },
            { id: 'K1', label: 'K1 (Side-out)' },
            { id: 'K2', label: 'K2 (Transition)' },
          ].map((ph) => (
            <button
              key={ph.id}
              type="button"
              onClick={() => setPhaseFilter(ph.id)}
              className={`h-7 border px-2 text-[11px] font-black ${
                phaseFilter === ph.id
                  ? 'border-emerald-300 bg-emerald-400 text-slate-950'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              {ph.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10px] font-black uppercase text-slate-400">Rot. Adv :</span>
          <button
            type="button"
            onClick={() => setRotationFilter('all')}
            className={`h-7 border px-2 text-[11px] font-black ${
              rotationFilter === 'all'
                ? 'border-sky-300 bg-sky-400 text-slate-950'
                : 'border-slate-700 bg-slate-950 text-slate-300'
            }`}
          >
            Toutes
          </button>
          <button
            type="button"
            onClick={() => setRotationFilter(curAwayRot)}
            className={`h-7 border px-2 text-[11px] font-black ${
              rotationFilter === curAwayRot
                ? 'border-amber-300 bg-amber-400 text-slate-950'
                : 'border-amber-500/40 bg-amber-950/30 text-amber-200'
            }`}
          >
            Actuelle ({curAwayRot})
          </button>
          {ROTATION_CYCLE.map((rot) => (
            <button
              key={rot}
              type="button"
              onClick={() => setRotationFilter(rot)}
              className={`h-7 border px-2 font-mono text-[11px] font-black ${
                rotationFilter === rot
                  ? 'border-sky-300 bg-sky-400 text-slate-950'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              {rot}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <span className="text-[10px] font-black uppercase text-slate-400">Couloir :</span>
          {[
            { id: 'all', label: 'Tous' },
            { id: '4', label: 'Aile 4' },
            { id: '2', label: 'Aile 2' },
            { id: '3', label: 'Centre' },
            { id: 'pipe', label: 'Pipe' },
          ].map((sl) => (
            <button
              key={sl.id}
              type="button"
              onClick={() => setAttackSlotFilter(sl.id)}
              className={`h-7 border px-2 text-[11px] font-black ${
                attackSlotFilter === sl.id
                  ? 'border-purple-300 bg-purple-400 text-slate-950'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              {sl.label}
            </button>
          ))}
        </div>
      </div>

      {/* SYNTHÈSE DES ALERTES PLAN DE JEU + CIBLES AU SERVICE CHEZ L'ADVERSAIRE */}
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="border border-slate-800 bg-slate-900/80 p-3">
          <div className="mb-2 flex items-center gap-2">
            <Crosshair className="h-4 w-4 text-emerald-400" />
            <strong className="text-xs font-black uppercase tracking-wider text-slate-200">
              Bilan Plan de Jeu (Confirmations & Déviations)
            </strong>
          </div>
          {globalChecks.length === 0 ? (
            <p className="text-xs text-slate-400">
              Sélectionnez une tendance attendue sur les cartes joueurs ci-dessous (ex. Diago en 4, Zone de service) : l’indicateur Confirmé / Déviation s’allumera dès 3 ballons.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {globalChecks.map(({ player, check }, idx) => {
                const badge = CHECK_BADGES[check.status] || CHECK_BADGES.pending;
                const Icon = badge.Icon;
                const titleMap = {
                  P4: `Attaque en 4 (${CONE_LABELS[check.expected] || check.expected})`,
                  P2: `Attaque en 2 (${CONE_LABELS[check.expected] || check.expected})`,
                  ServeZone: `Service (${SERVE_ZONE_LABELS[check.expected] || check.expected})`,
                };
                return (
                  <div
                    key={`${player.number}-${check.key}-${idx}`}
                    className={`flex items-center justify-between border px-2.5 py-1.5 text-xs ${badge.cls}`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0" />
                      <strong>
                        #{player.number} {player.name || ''} · {titleMap[check.key]}
                      </strong>
                    </div>
                    <span className="font-mono text-xs font-black">
                      {badge.label} ({check.actualPct}% sur {check.sample})
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="border border-slate-800 bg-slate-900/80 p-3">
          <div className="mb-2 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-300" />
            <strong className="text-xs font-black uppercase tracking-wider text-slate-200">
              Cibles Réception Adverses (où servir avec notre équipe)
            </strong>
          </div>
          {plan.receptionTargets.length === 0 ? (
            <p className="text-xs text-slate-400">
              Aucune réception adverse enregistrée sur cette période.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {plan.receptionTargets.slice(0, 3).map((rec, index) => (
                <div
                  key={rec.number}
                  className={`border p-2 ${
                    index === 0
                      ? 'border-amber-400/60 bg-amber-950/30'
                      : 'border-slate-800 bg-slate-950'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <strong className="font-mono text-sm font-black text-white">
                      #{rec.number} {rec.name}
                    </strong>
                    {index === 0 && (
                      <span className="bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-slate-950">
                        CIBLE N°1
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] font-bold text-slate-300">
                    <span>Pos : {rec.reception.positivePct ?? 0}%</span>
                    <span>Aces : {rec.reception.errors}</span>
                    <span>({rec.reception.total} b.)</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* FICHES INDIVIDUELLES ADVERSES : TRAJECTOIRES ATTAQUE + SERVICE + CÔNES */}
      {plan.players.length === 0 ? (
        <div className="border border-dashed border-slate-700 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
          Aucune action adverse enregistrée pour le moment. Tracez les services et attaques dans Click & Scout pour alimenter automatiquement le plan de jeu.
        </div>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {plan.players.map((player) => {
            const filteredAttackShots =
              attackSlotFilter === 'all'
                ? player.attackShots
                : player.attackShots.filter((s) =>
                    attackSlotFilter === '2'
                      ? s.attack_slot === '2' || s.attack_slot === 'back1'
                      : s.attack_slot === attackSlotFilter
                  );

            const { P4, P2, P3, Pipe } = player.attackPlan.cones;
            const exp = player.expectation || {};

            return (
              <article
                key={player.number}
                className="flex flex-col gap-2.5 border border-slate-800 bg-slate-900/90 p-3"
              >
                {/* En-tête Joueur Adverse + Badges de confirmation */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-9 min-w-9 items-center justify-center bg-sky-500/20 px-2 font-mono text-base font-black text-sky-200 border border-sky-400/40">
                      #{player.number}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <strong className="text-sm font-black text-white">
                          {player.name || `Adversaire #${player.number}`}
                        </strong>
                        <span className="border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                          {roleLabel(player.role)}
                        </span>
                      </div>
                      <div className="flex gap-3 text-[11px] font-bold text-slate-400">
                        <span>
                          Att : <strong className="text-amber-200">{player.attack.kills}/{player.attack.total}</strong>{' '}
                          (Eff {player.attack.efficiency != null ? `${Math.round(player.attack.efficiency)}%` : '—'})
                        </span>
                        <span>
                          Serv : <strong className="text-sky-200">{player.servePlan.total}</strong>{' '}
                          ({player.servePlan.aces} Ace · {player.servePlan.faults} Fte)
                        </span>
                        <span>
                          Fautes tot. : <strong className="text-rose-300">{player.faults.total}</strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Badges Plan de jeu de ce joueur */}
                  <div className="flex flex-wrap gap-1">
                    {(player.checks || []).map((chk) => {
                      const b = CHECK_BADGES[chk.status] || CHECK_BADGES.pending;
                      return (
                        <span
                          key={chk.key}
                          className={`border px-2 py-0.5 text-[10px] font-black ${b.cls}`}
                        >
                          {chk.key} : {b.label}
                          {chk.actualPct != null ? ` (${chk.actualPct}%)` : ''}
                        </span>
                      );
                    })}
                  </div>
                </div>

                {/* Mini-terrains côte à côte : ATTAQUE & SERVICE */}
                <div className="grid gap-2 sm:grid-cols-2">
                  <MiniTrajectoryCourt
                    shots={filteredAttackShots}
                    kind="attack"
                    title={`Trajectoires Attaque${attackSlotFilter !== 'all' ? ` (${attackSlotFilter.toUpperCase()})` : ''}`}
                  />
                  <MiniTrajectoryCourt
                    shots={player.serveShots}
                    kind="serve"
                    title={`Trajectoires Service${
                      player.servePlan.dominantType
                        ? ` · ${player.servePlan.dominantType === 'float' ? 'Flottant' : 'Smashé'}`
                        : ''
                    }`}
                  />
                </div>

                {/* Chiffres des Cônes d'Attaque & Zones de Service */}
                <div className="grid gap-2 text-[11px] sm:grid-cols-2">
                  <div className="border border-slate-800 bg-slate-950 p-2">
                    <div className="mb-1 font-black uppercase text-amber-300">
                      Cônes d’attaque réels
                    </div>
                    {P4.total > 0 && (
                      <div className="flex justify-between text-slate-300">
                        <span>En 4 ({P4.total}) :</span>
                        <strong className="font-mono">
                          Diago {pct(P4.cross, P4.total)} · Ligne {pct(P4.line, P4.total)} · Cut {pct(P4.cut, P4.total)}
                        </strong>
                      </div>
                    )}
                    {P2.total > 0 && (
                      <div className="flex justify-between text-slate-300">
                        <span>En 2 ({P2.total}) :</span>
                        <strong className="font-mono">
                          Diago {pct(P2.cross, P2.total)} · Ligne {pct(P2.line, P2.total)} · Cut {pct(P2.cut, P2.total)}
                        </strong>
                      </div>
                    )}
                    {P3.total > 0 && (
                      <div className="flex justify-between text-slate-300">
                        <span>Centre ({P3.total}) :</span>
                        <strong className="font-mono">
                          Z1 {pct(P3.right, P3.total)} · Z5 {pct(P3.left, P3.total)} · Z6 {pct(P3.center, P3.total)}
                        </strong>
                      </div>
                    )}
                    {Pipe.total > 0 && (
                      <div className="flex justify-between text-slate-300">
                        <span>Pipe ({Pipe.total}) :</span>
                        <strong className="font-mono">
                          {Pipe.kills} pts / {Pipe.total}
                        </strong>
                      </div>
                    )}
                    {player.attackPlan.total === 0 && (
                      <span className="text-slate-500">Aucune trajectoire d’attaque.</span>
                    )}
                  </div>

                  <div className="border border-slate-800 bg-slate-950 p-2">
                    <div className="mb-1 font-black uppercase text-sky-300">
                      Zones de service ciblées
                    </div>
                    {player.servePlan.inPlay > 0 ? (
                      <>
                        <div className="flex flex-wrap gap-2 font-mono text-slate-200">
                          {player.servePlan.zones
                            .filter((z) => z.count > 0)
                            .map((z) => (
                              <span key={z.zone}>
                                {SERVE_ZONE_LABELS[z.zone]}: <strong>{z.pct}%</strong> ({z.count})
                              </span>
                            ))}
                        </div>
                        {player.servePlan.topReceiverTarget && (
                          <div className="mt-1 text-[10px] font-bold text-slate-400">
                            Cible chez nous :{' '}
                            <strong className="text-amber-200">
                              #{player.servePlan.topReceiverTarget.num}
                            </strong>{' '}
                            ({player.servePlan.topReceiverTarget.total} b.,{' '}
                            {player.servePlan.topReceiverTarget.trouble} en difficulté)
                          </div>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-500">Aucun service en jeu tracé.</span>
                    )}
                  </div>
                </div>

                {/* Hypothèses Plan de Jeu éditables en 1 clic (masqué si vide en lecture seule) */}
                {(!readOnly || exp.expectedP4 || exp.expectedP2 || exp.expectedServeZone) && (
                  <div className="flex flex-wrap items-center gap-2 border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px]">
                    <span className="font-black uppercase text-emerald-300">Plan attendu :</span>
                    {readOnly ? (
                      <div className="flex flex-wrap gap-2 font-bold text-slate-300">
                        {exp.expectedP4 && <span>En 4 : {CONE_LABELS[exp.expectedP4]}</span>}
                        {exp.expectedP2 && <span>En 2 : {CONE_LABELS[exp.expectedP2]}</span>}
                        {exp.expectedServeZone && (
                          <span>Serv : {SERVE_ZONE_LABELS[exp.expectedServeZone]}</span>
                        )}
                      </div>
                    ) : (
                      <>
                        <label className="flex items-center gap-1">
                          <span className="text-slate-400">En 4</span>
                          <select
                            value={exp.expectedP4 || ''}
                            onChange={(e) =>
                              handleExpectationChange(player.number, { expectedP4: e.target.value })
                            }
                            className="h-7 border border-slate-700 bg-slate-900 px-1.5 text-[11px] font-bold text-white"
                          >
                            <option value="">—</option>
                            <option value="cross">Diago (Z5)</option>
                            <option value="line">Ligne (Z1)</option>
                            <option value="cut">Cut court</option>
                            <option value="middle">Centre (Z6)</option>
                          </select>
                        </label>
                        <label className="flex items-center gap-1">
                          <span className="text-slate-400">En 2</span>
                          <select
                            value={exp.expectedP2 || ''}
                            onChange={(e) =>
                              handleExpectationChange(player.number, { expectedP2: e.target.value })
                            }
                            className="h-7 border border-slate-700 bg-slate-900 px-1.5 text-[11px] font-bold text-white"
                          >
                            <option value="">—</option>
                            <option value="cross">Diago (Z1)</option>
                            <option value="line">Ligne (Z5)</option>
                            <option value="cut">Cut court</option>
                            <option value="middle">Centre (Z6)</option>
                          </select>
                        </label>
                        <label className="flex items-center gap-1">
                          <span className="text-slate-400">Serv.</span>
                          <select
                            value={exp.expectedServeZone || ''}
                            onChange={(e) =>
                              handleExpectationChange(player.number, {
                                expectedServeZone: e.target.value,
                              })
                            }
                            className="h-7 border border-slate-700 bg-slate-900 px-1.5 text-[11px] font-bold text-white"
                          >
                            <option value="">—</option>
                            <option value="5">Zone 5</option>
                            <option value="6">Zone 6</option>
                            <option value="1">Zone 1</option>
                            <option value="short">Court</option>
                          </select>
                        </label>
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
