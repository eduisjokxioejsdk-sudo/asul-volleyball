import React, { useMemo, useState } from 'react';
import { BarChart3, Layers3, SlidersHorizontal } from 'lucide-react';
import {
  computeExcelDistributionReport,
  EXCEL_ROTATION_ORDER,
} from '../../../utils/excelDistributionEngine';
import {
  ExcelDistributionCourtCard,
  ExcelOffensiveOrgCourtCard,
} from '../../../components/ExcelDistributionReport';
import { fastDirectRowsToPossessions } from '../utils/distributionBridge';

const ROTATIONS = ['ALL', ...EXCEL_ROTATION_ORDER.map(String)];
const PHASES = [
  { id: 'ALL', label: 'Toutes phases' },
  { id: 'K1', label: 'Réception' },
  { id: 'K2', label: 'Transition' },
];

function fmtPct(value) {
  return value == null || Number.isNaN(Number(value))
    ? '—'
    : `${Math.round(Number(value))}%`;
}

function Kpi({ label, value, hint = '', tone = 'sky' }) {
  const tones = {
    sky: 'border-sky-500/40 bg-sky-500/10 text-sky-200',
    emerald: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
    amber: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
    violet: 'border-violet-500/40 bg-violet-500/10 text-violet-200',
  };
  return (
    <div className={`rounded-2xl border p-3 ${tones[tone] || tones.sky}`}>
      <div className="text-[10px] font-black uppercase tracking-wider opacity-80">{label}</div>
      <div className="mt-1 text-2xl font-black text-white">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] font-semibold text-slate-400">{hint}</div>}
    </div>
  );
}

/** Document vert de distribution, alimenté par la saisie tactile. */
export default function LiveDistributionReport({ rows = [], teamName = 'Notre équipe' }) {
  const [rotation, setRotation] = useState('ALL');
  const [setter, setSetter] = useState('ALL');
  const [phase, setPhase] = useState('ALL');

  const possessions = useMemo(() => fastDirectRowsToPossessions(rows), [rows]);
  const setters = useMemo(() => {
    const counts = new Map();
    possessions.forEach((possession) => {
      const key = String(possession.setterNumber || 'NP');
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [possessions]);

  const report = useMemo(
    () =>
      computeExcelDistributionReport(possessions, {
        setterFilter: setter,
        phaseFilter: phase,
        rotationFilter: rotation,
      }),
    [phase, possessions, rotation, setter]
  );

  const selectedRotationIndex = EXCEL_ROTATION_ORDER.indexOf(Number(rotation));
  const court =
    rotation === 'ALL'
      ? report.globalCourt
      : report.byRotation[selectedRotationIndex] || report.globalCourt;
  const orga =
    rotation === 'ALL' ? null : report.offensiveOrg[selectedRotationIndex] || null;
  const totalKills = court?.totalKills || 0;
  const totalActions = court?.totalActions || 0;
  const bestBox = useMemo(() => {
    const entries = Object.entries(court?.boxes || {});
    return entries.sort((a, b) => (b[1]?.q || 0) - (a[1]?.q || 0))[0] || null;
  }, [court]);

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto bg-slate-950 p-3 text-slate-100">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Layers3 className="h-5 w-5 text-emerald-300" />
            <h2 className="text-lg font-black text-white">Distribution · document vert</h2>
          </div>
          <p className="text-xs font-semibold text-slate-400">
            {teamName} · {possessions.length} attaques calculées en direct
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-bold text-slate-300">
          <BarChart3 className="h-3.5 w-3.5 text-emerald-300" />
          {possessions.length ? 'Synchronisé' : 'En attente de distribution'}
        </div>
      </header>

      <div className="grid grid-cols-6 gap-2">
        {ROTATIONS.map((value) => {
          const active = rotation === value;
          const count =
            value === 'ALL'
              ? report.allPossessionsCount
              : report.byRotation[EXCEL_ROTATION_ORDER.indexOf(Number(value))]?.totalActions || 0;
          return (
            <button
              key={value}
              type="button"
              onClick={() => setRotation(value)}
              className={`rounded-2xl border-2 px-2 py-2 transition active:scale-95 ${
                active
                  ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                  : 'border-slate-800 bg-slate-900 text-slate-200'
              }`}
            >
              <span className="block text-lg font-black leading-none">
                {value === 'ALL' ? 'TOTAL' : `P${value}`}
              </span>
              <span className="mt-1 block text-[10px] font-bold opacity-75">{count} act.</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/90 px-3 py-2">
        <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
        {setters.length > 1 && (
          <select
            value={setter}
            onChange={(event) => setSetter(event.target.value)}
            className="h-8 rounded-xl border border-slate-700 bg-slate-800 px-2 text-xs font-bold text-white"
          >
            <option value="ALL">Tous les passeurs</option>
            {setters.map(([code, count]) => (
              <option key={code} value={code}>
                {code === 'NP' ? 'Non passeur' : `Passeur #${code}`} ({count})
              </option>
            ))}
          </select>
        )}
        <div className="flex flex-wrap gap-1">
          {PHASES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPhase(item.id)}
              className={`h-8 rounded-xl border px-2.5 text-[11px] font-bold ${
                phase === item.id
                  ? 'border-amber-300 bg-amber-400 text-slate-950'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {(setter !== 'ALL' || phase !== 'ALL') && (
          <button
            type="button"
            onClick={() => {
              setSetter('ALL');
              setPhase('ALL');
            }}
            className="ml-auto text-[11px] font-black text-emerald-300"
          >
            Réinitialiser les filtres
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label="Attaques distribuées" value={totalActions} hint={rotation === 'ALL' ? 'Toutes rotations' : `Rotation P${rotation}`} />
        <Kpi label="Attaques gagnantes" value={totalKills} hint={`${fmtPct(court?.totalEffPct)} d'efficacité`} tone="emerald" />
        <Kpi label="Zone dominante" value={bestBox ? bestBox[0] : '—'} hint={bestBox ? `${bestBox[1].q} ballons` : 'Aucune donnée'} tone="amber" />
        <Kpi label="Passeurs utilisés" value={setters.length} hint={setter === 'ALL' ? 'Tous confondus' : `Filtre #${setter}`} tone="violet" />
      </div>


      {!totalActions ? (
        <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
          Saisissez une distribution pour afficher automatiquement le rapport vert.
        </div>
      ) : (
        <div className={`grid gap-4 ${orga ? 'xl:grid-cols-2' : 'xl:grid-cols-1'}`}>
          <section className="rounded-2xl border border-slate-700 bg-white p-2.5 shadow-xl">
            <ExcelDistributionCourtCard
              courtStats={{
                ...court,
                title: rotation === 'ALL' ? 'Distribution globale' : `Distribution P${rotation}`,
              }}
              customNotes={{}}
              onSaveNote={() => {}}
              excelTheme
            />
          </section>
          {orga && (
            <section className="rounded-2xl border border-slate-700 bg-white p-2.5 shadow-xl">
              <ExcelOffensiveOrgCourtCard
                orgaStats={{
                  ...orga,
                  title:
                    rotation === 'ALL'
                      ? 'Organisation offensive globale'
                      : `Organisation offensive P${rotation}`,
                }}
                customNotes={{}}
                onSaveNote={() => {}}
                excelTheme
              />
            </section>
          )}
        </div>
      )}

      <p className="pb-2 text-[10px] font-semibold text-slate-500">
        Les pourcentages sont calculés sur les lignes de distribution saisies. Réception et
        transition utilisent le type de service enregistré.
      </p>
    </div>
  );
}

