import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Crosshair,
  Layers3,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import {
  computeExcelDistributionReport,
  EXCEL_ROTATION_ORDER,
} from '../../../utils/excelDistributionEngine';
import {
  ExcelDistributionCourtCard,
  ExcelOffensiveOrgCourtCard,
} from '../../../components/ExcelDistributionReport';
import { fastDirectRowsToPossessions } from '../utils/distributionBridge';
import {
  availableSets,
  buildLiveBenchModel,
  buildPlayerStats,
  buildTeamConfig,
  currentSet,
} from '../utils/liveModel';

const ALERT_STYLE = {
  critical: {
    card: 'border-rose-400/70 bg-gradient-to-br from-rose-950 to-slate-950',
    badge: 'border-rose-400/50 bg-rose-500/20 text-rose-100',
    metric: 'text-rose-200',
    Icon: AlertTriangle,
  },
  warning: {
    card: 'border-amber-400/60 bg-gradient-to-br from-amber-950/80 to-slate-950',
    badge: 'border-amber-400/50 bg-amber-500/20 text-amber-100',
    metric: 'text-amber-200',
    Icon: Target,
  },
  opportunity: {
    card: 'border-emerald-400/60 bg-gradient-to-br from-emerald-950/80 to-slate-950',
    badge: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100',
    metric: 'text-emerald-200',
    Icon: Sparkles,
  },
};

function fmt(value, suffix = '%') {
  return value == null || Number.isNaN(Number(value)) ? '—' : `${Math.round(value)}${suffix}`;
}

function Scoreboard({ statsState, homeName, awayName, setFilter, setSetFilter, sets }) {
  const scores = statsState?.match?.scores || [];
  const score =
    setFilter === 'all'
      ? scores.reduce(
          (total, item) => ({
            us: total.us + (Number(item?.u) || 0),
            opp: total.opp + (Number(item?.o) || 0),
          }),
          { us: 0, opp: 0 }
        )
      : {
          us: Number(scores[Number(setFilter) - 1]?.u) || 0,
          opp: Number(scores[Number(setFilter) - 1]?.o) || 0,
        };
  return (
    <section className="rounded-2xl border border-slate-700 bg-slate-900 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="rounded-lg bg-amber-400 px-2 py-1 font-mono text-[10px] font-black text-slate-950">
            MODE BANC · SET {setFilter === 'all' ? 'MATCH' : setFilter}
          </span>
          <div className="truncate text-sm font-black text-sky-300">{homeName}</div>
          <div className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-1 font-mono text-2xl font-black text-white">
            {score.us} — {score.opp}
          </div>
          <div className="truncate text-sm font-black text-orange-300">{awayName}</div>
        </div>
        <div className="flex flex-wrap gap-1">
          {sets.map((setNumber) => (
            <button
              key={setNumber}
              type="button"
              onClick={() => setSetFilter(String(setNumber))}
              className={`h-8 rounded-lg border px-2.5 text-[11px] font-black ${
                setFilter === String(setNumber)
                  ? 'border-amber-300 bg-amber-400 text-slate-950'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              Set {setNumber}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSetFilter('all')}
            className={`h-8 rounded-lg border px-2.5 text-[11px] font-black ${
              setFilter === 'all'
                ? 'border-amber-300 bg-amber-400 text-slate-950'
                : 'border-slate-700 bg-slate-800 text-slate-300'
            }`}
          >
            Match
          </button>
        </div>
      </div>
    </section>
  );
}

function TeamComparison({ home, away, homeName, awayName }) {
  const rows = [
    { label: 'Efficacité attaque', mine: home.attack.efficiency, theirs: away.attack.efficiency },
    { label: 'Réception positive', mine: home.reception.positivePct, theirs: away.reception.positivePct },
    { label: 'Points au bloc', mine: home.block.points, theirs: away.block.points, raw: true },
    { label: 'Réussite défense', mine: home.defense.successPct, theirs: away.defense.successPct },
    { label: 'Fautes directes', mine: home.faults, theirs: away.faults, raw: true, inverse: true },
  ];
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3">
      <div className="mb-2 flex items-center gap-2">
        <Activity className="h-4 w-4 text-amber-300" />
        <strong className="text-xs font-black uppercase tracking-wider text-slate-200">
          Indicateurs clés
        </strong>
      </div>
      <div className="flex flex-col gap-1.5">
        {rows.map((row) => {
          const mineText = fmt(row.mine, row.raw ? '' : '%');
          const theirsText = fmt(row.theirs, row.raw ? '' : '%');
          const mineBetter = row.inverse ? row.mine < row.theirs : row.mine > row.theirs;
          return (
            <div key={row.label} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl bg-slate-950 px-2 py-1.5">
              <span className={`text-right font-mono text-lg font-black ${mineBetter ? 'text-emerald-300' : 'text-slate-300'}`}>
                {mineText}
              </span>
              <span className="min-w-[130px] text-center text-[10px] font-bold uppercase tracking-wide text-slate-500">
                {row.label}
              </span>
              <span className={`font-mono text-lg font-black ${!mineBetter ? 'text-rose-300' : 'text-slate-300'}`}>
                {theirsText}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[9px] font-black uppercase">
        <span className="text-sky-300">{homeName}</span>
        <span className="text-orange-300">{awayName}</span>
      </div>
    </section>
  );
}

function OnCourtPlayers({ players, teamName }) {
  const onCourt = players.filter((player) => player.starter);
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3">
      <div className="mb-2 flex items-center gap-2">
        <Users className="h-4 w-4 text-sky-300" />
        <strong className="text-xs font-black uppercase tracking-wider text-slate-200">
          Nos joueurs sur le terrain · {teamName}
        </strong>
      </div>
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-3">
        {onCourt.map((player) => (
          <div key={player.number} className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 p-2">
            <span className="flex h-9 min-w-9 items-center justify-center rounded-lg bg-sky-500/20 px-1 font-mono text-sm font-black text-sky-200">
              {player.number}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-black text-white">{player.name || `Joueur #${player.number}`}</div>
              <div className="flex gap-2 text-[10px] font-bold text-slate-400">
                <span>Att {fmt(player.attack.efficiency)}</span>
                <span>Réc {fmt(player.reception.positivePct)}</span>
                <span>F {player.faults.total}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}


function BenchDistribution({ rows = [], teamName = 'Notre équipe' }) {
  const possessions = useMemo(() => fastDirectRowsToPossessions(rows), [rows]);
  const [requestedRotation, setRequestedRotation] = useState(null);

  const currentRotation = useMemo(() => {
    for (let index = possessions.length - 1; index >= 0; index -= 1) {
      const value = Number(possessions[index]?.rotation);
      if (value >= 1 && value <= 6) return String(value);
    }
    return '1';
  }, [possessions]);

  const selectedRotation = requestedRotation || currentRotation;
  const selectedIndex = EXCEL_ROTATION_ORDER.indexOf(Number(selectedRotation));

  const rotationCounts = useMemo(() => {
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    possessions.forEach((possession) => {
      const value = Number(possession.rotation);
      if (counts[value] !== undefined) counts[value] += 1;
    });
    return counts;
  }, [possessions]);

  const selectedPossessions = useMemo(
    () => possessions.filter((possession) => Number(possession.rotation) === Number(selectedRotation)),
    [possessions, selectedRotation]
  );

  const report = useMemo(
    () =>
      computeExcelDistributionReport(possessions, {
        setterFilter: 'ALL',
        phaseFilter: 'ALL',
        rotationFilter: selectedRotation,
      }),
    [possessions, selectedRotation]
  );

  const court = report.byRotation[selectedIndex] || report.globalCourt;
  const organization = report.offensiveOrg[selectedIndex] || null;
  const positiveReceptions = selectedPossessions.filter((possession) =>
    ['#', '+'].includes(String(possession.receptionQuality || '').trim())
  ).length;
  const receptionPct = selectedPossessions.length
    ? Math.round((positiveReceptions / selectedPossessions.length) * 100)
    : null;

  return (
    <section className="border border-slate-800 bg-slate-900/80 p-3">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers3 className="h-4 w-4 text-emerald-300" />
          <div>
            <strong className="block text-xs font-black uppercase tracking-wider text-slate-200">
              Distribution · document vert
            </strong>
            <span className="text-[10px] font-semibold text-slate-500">
              {teamName} · position actuelle P{currentRotation} · P{selectedRotation} affichée
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-black uppercase">
          <span className="border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-emerald-200">
            {selectedPossessions.length} action{selectedPossessions.length > 1 ? 's' : ''}
          </span>
          <span className="border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-sky-200">
            Réception + {receptionPct == null ? '—' : `${receptionPct}%`}
          </span>
        </div>
      </header>

      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {EXCEL_ROTATION_ORDER.map((rotation) => {
          const value = String(rotation);
          const active = selectedRotation === value;
          return (
            <button
              key={value}
              type="button"
              onClick={() => setRequestedRotation(value)}
              className={`relative border-2 px-2 py-2 transition active:scale-95 ${
                active
                  ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                  : 'border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <span className="block text-base font-black leading-none">P{value}</span>
              <span className={`mt-1 block text-[9px] font-bold ${active ? 'text-emerald-950' : 'text-slate-500'}`}>
                {rotationCounts[value]} act.
              </span>
              {currentRotation === value && (
                <span className="absolute right-1 top-1 block h-1.5 w-1.5 bg-amber-300" title="Position actuelle" />
              )}
            </button>
          );
        })}
      </div>

      {requestedRotation && requestedRotation !== currentRotation && (
        <button
          type="button"
          onClick={() => setRequestedRotation(null)}
          className="mt-1.5 border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-black text-amber-200"
        >
          Revenir à la position actuelle · P{currentRotation}
        </button>
      )}

      {selectedPossessions.length === 0 ? (
        <div className="mt-2 border border-dashed border-slate-700 bg-slate-950/60 p-6 text-center text-xs font-semibold text-slate-400">
          Aucune distribution enregistrée en P{selectedRotation}.
        </div>
      ) : (
        <div className="mt-2 grid gap-2 xl:grid-cols-2">
          <section className="border border-slate-700 bg-white p-2">
            <ExcelDistributionCourtCard
              courtStats={{ ...court, title: `Distribution · P${selectedRotation}` }}
              customNotes={{}}
              onSaveNote={() => {}}
              excelTheme
            />
          </section>
          {organization && (
            <section className="border border-slate-700 bg-white p-2">
              <ExcelOffensiveOrgCourtCard
                orgaStats={{ ...organization, title: `Organisation offensive · P${selectedRotation}` }}
                customNotes={{}}
                onSaveNote={() => {}}
                excelTheme
              />
            </section>
          )}
        </div>
      )}
    </section>
  );
}

function AlertCard({ alert, featured = false }) {
  const style = ALERT_STYLE[alert.severity] || ALERT_STYLE.warning;
  const Icon = style.Icon;
  return (
    <article
      className={`rounded-2xl border p-3 ${style.card} ${featured ? 'ring-1 ring-white/10' : ''}`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9px] font-black ${style.badge}`}>
              <Icon className="h-3 w-3" />
              {alert.badge}
            </span>
            <span className="text-[9px] font-black uppercase tracking-wide text-slate-500">
              {alert.scope}
            </span>
          </div>
          <h3 className="text-sm font-black text-white">{alert.title}</h3>
          <div className="mt-1 flex items-baseline gap-2">
            <strong className={`font-mono font-black ${featured ? 'text-4xl' : 'text-2xl'} ${style.metric}`}>
              {alert.metric}
            </strong>
            <span className="text-[11px] font-semibold text-slate-400">{alert.metricLabel}</span>
          </div>
        </div>
      </div>
    </article>
  );
}

/**
 * Banc unique : les alertes et les chiffres décisifs passent avant le reste.
 * Aucune caméra ni messagerie ne figure dans ce parcours.
 */
export default function LiveBenchView({
  statsState,
  homeTeam = null,
  awayTeam = null,
  distributionRows = [],
}) {
  const initialSet = String(currentSet(statsState));
  const [setFilter, setSetFilter] = useState(initialSet);
  const sets = useMemo(() => availableSets(statsState), [statsState]);
  const liveSet = currentSet(statsState);

  useEffect(() => {
    setSetFilter(String(liveSet));
  }, [liveSet]);
  const model = useMemo(
    () =>
      buildLiveBenchModel({
        statsState,
        homeTeam,
        awayTeam,
        setFilter: setFilter === 'all' ? 'all' : Number(setFilter),
      }),
    [awayTeam, homeTeam, setFilter, statsState]
  );

  const ourPlayers = useMemo(() => {
    const config = buildTeamConfig(statsState?.players || [], homeTeam);
    const byNumber = new Map(config.roster.map((player) => [player.number, player]));
    return buildPlayerStats(
      statsState,
      'home',
      setFilter === 'all' ? 'all' : Number(setFilter),
      config.roster
    ).map((player) => {
      const rosterPlayer = byNumber.get(player.number);
      return {
        ...player,
        role: rosterPlayer?.role || player.role,
        starter: rosterPlayer?.starter ?? player.starter,
      };
    });
  }, [homeTeam, setFilter, statsState]);

  const hasActions = (statsState?.actions || []).length > 0;
  const critical = model.alerts.filter((alert) => alert.severity === 'critical');
  const otherAlerts = model.alerts.filter((alert) => alert.severity !== 'critical');

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto bg-slate-950 p-3 text-slate-100">
      <Scoreboard
        statsState={statsState}
        homeName={model.homeName}
        awayName={model.awayName}
        setFilter={setFilter}
        setSetFilter={setSetFilter}
        sets={sets}
      />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Crosshair className="h-5 w-5 text-amber-300" />
          <h2 className="text-lg font-black text-white">Banc · alertes tactiques</h2>
        </div>
        <span className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-black text-amber-200">
          Lecture seule
        </span>
      </div>

      {!hasActions ? (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
          En attente des premières actions : les alertes apparaîtront dès qu’un échantillon
          suffisant sera saisi.
        </div>
      ) : model.alerts.length === 0 ? (
        <div className="rounded-2xl border border-slate-700 bg-slate-900/60 p-5 text-center text-sm font-semibold text-slate-300">
          Échantillon encore insuffisant pour une alerte fiable. Les indicateurs se mettent à jour
          à chaque action.
        </div>
      ) : (
        <div className="grid gap-2 xl:grid-cols-2">
          {[...critical, ...otherAlerts].map((alert, index) => (
            <AlertCard key={alert.id} alert={alert} featured={index === 0} />
          ))}
        </div>
      )}

      <BenchDistribution rows={distributionRows} teamName={model.homeName} />

      <div className="grid gap-3 xl:grid-cols-2">
        <TeamComparison
          home={model.home}
          away={model.away}
          homeName={model.homeName}
          awayName={model.awayName}
        />
        <OnCourtPlayers players={ourPlayers} teamName={model.homeName} />
      </div>

      <p className="pb-2 text-[10px] font-semibold text-slate-500">
        Seuils d’alerte : au moins 3 ballons pour les tendances joueurs, 3 fautes sur les
        10 dernières actions. Les rotations et contreurs non saisis ne sont pas estimés.
      </p>
    </div>
  );
}

