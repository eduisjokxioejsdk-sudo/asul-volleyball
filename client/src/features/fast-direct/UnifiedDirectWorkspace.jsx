import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Crosshair,
  GitCompareArrows,
  LayoutGrid,
  LogOut,
  Tablet,
  Zap,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import FastDirectJoinLinks from './components/FastDirectJoinLinks';
import FastDirectStatsPane from './components/FastDirectStatsPane';
import FastDirectWorkspace from './FastDirectWorkspace';
import LiveAdvancedTables from './components/LiveAdvancedTables';
import LiveBenchView from './components/LiveBenchView';
import LiveDistributionReport from './components/LiveDistributionReport';
import LivePlayerComparison from './components/LivePlayerComparison';
import useFastDirectSessionState from './hooks/useFastDirectSessionState';
import useFastDirectStatsState from './hooks/useFastDirectStatsState';
import { currentSet } from './utils/liveModel';

function SyncBadge({ state, label }) {
  const tones = {
    synced: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
    syncing: 'border-sky-500/40 bg-sky-500/10 text-sky-200',
    offline: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
    error: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-black ${tones[state] || tones.syncing}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${state === 'synced' ? 'bg-emerald-300' : 'bg-current'}`} />
      {label}
    </span>
  );
}

/** Workspace unique du Direct : mêmes vues pour les appareils Stats et Banc. */
export default function UnifiedDirectWorkspace({
  session,
  user = null,
  onLogout = null,
  homeTeam = null,
  awayTeam = null,
  initialData = null,
  deviceRole = 'stats',
}) {
  const navigate = useNavigate();
  const readOnly = deviceRole === 'bench';
  const stats = useFastDirectStatsState(session?.id, { enabled: Boolean(session?.id) });
  const distribution = useFastDirectSessionState(session?.id);
  const [tab, setTab] = useState(readOnly ? 'bench' : 'live');
  const [distributionView, setDistributionView] = useState(readOnly ? 'report' : 'input');

  const tabs = useMemo(
    () =>
      readOnly
        ? [
            { key: 'distribution', label: 'Distribution', icon: LayoutGrid },
            { key: 'bench', label: 'Banc', icon: Crosshair },
            { key: 'tables', label: 'Tableaux', icon: BarChart3 },
            { key: 'compare', label: 'Comparatif', icon: GitCompareArrows },
          ]
        : [
            { key: 'live', label: 'Match live', icon: Zap },
            { key: 'distribution', label: 'Distribution', icon: LayoutGrid },
            { key: 'bench', label: 'Banc', icon: Crosshair },
            { key: 'tables', label: 'Tableaux', icon: BarChart3 },
            { key: 'compare', label: 'Comparatif', icon: GitCompareArrows },
          ],
    [readOnly]
  );

  const setNumber = currentSet(stats.state);
  const homeName = stats.state?.match?.us || session?.team1_name || 'Notre équipe';
  const awayName = stats.state?.match?.opp || session?.team2_name || 'Adversaire';
  const statsRevision = stats.revision;
  const starterNumbers = useMemo(() => {
    const lineup = distribution.state?.teamLineup;
    if (!lineup || typeof lineup !== 'object') return [];
    const ordered = ['1', '2', '3', '4', '5', '6', ...Object.keys(lineup)]
      .map((key) => {
        const slot = lineup[key];
        return slot && typeof slot === 'object' ? slot.num ?? slot.starterNum : slot;
      })
      .map((value) => String(value ?? '').trim())
      .filter(Boolean);
    return [...new Set(ordered)];
  }, [distribution.state?.teamLineup]);

  return (
    <div className="fast-direct-root h-screen min-h-screen overflow-hidden">
      <header className="z-40 shrink-0 border-b border-slate-800 bg-slate-950/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/direct')}
              className="flex h-9 shrink-0 items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs font-black text-slate-200 hover:bg-slate-800"
              title="Retour aux sessions Direct"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Direct</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-black text-white">
                  {homeName} <span className="text-amber-300">vs</span> {awayName}
                </span>
                <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-200">
                  {readOnly ? 'Banc' : 'Stats'}
                </span>
              </div>
              <div className="flex items-center gap-2 truncate text-[10px] font-semibold text-slate-400">
                <span>{session?.name || 'Direct'}</span>
                <span>·</span>
                <span>Set {setNumber}</span>
                <span>·</span>
                <span>code {session?.join_code || '—'}</span>
              </div>
            </div>
          </div>

          <nav
            className="flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/95 p-1"
            aria-label="Direct"
          >
            {tabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-black transition sm:px-3 sm:text-xs ${
                    active
                      ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5">
            <SyncBadge
              state={stats.error ? 'error' : stats.loading ? 'syncing' : 'synced'}
              label={statsRevision ? `Stats v${statsRevision}` : 'Stats'}
            />
            <SyncBadge
              state={distribution.error ? 'error' : distribution.loading ? 'syncing' : 'synced'}
              label="Distribution"
            />
            <FastDirectJoinLinks session={session} />
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="flex h-9 items-center rounded-xl border border-slate-700 bg-slate-900 px-2 text-xs font-bold text-slate-300 hover:bg-slate-800"
                title="Déconnexion"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {(stats.error || distribution.error) && (
          <div className="shrink-0 border-b border-amber-500/40 bg-amber-950/60 px-3 py-1.5 text-[11px] font-bold text-amber-100">
            {stats.error || distribution.error}
          </div>
        )}

        {!readOnly && (
          <FastDirectStatsPane
            session={session}
            homeTeam={homeTeam}
            awayTeam={awayTeam}
            readOnly={false}
            active={tab === 'live'}
            inputOnly
            starterNumbers={starterNumbers}
          />
        )}

        {tab === 'distribution' && (
          <div className="flex h-full min-h-0 flex-col">
            {!readOnly && (
              <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-slate-800 bg-slate-950 px-3 py-1.5">
                <button
                  type="button"
                  onClick={() => setDistributionView('input')}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11px] font-black ${
                    distributionView === 'input'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-900 text-slate-300'
                  }`}
                >
                  <Tablet className="h-3.5 w-3.5" /> Saisie
                </button>
                <button
                  type="button"
                  onClick={() => setDistributionView('report')}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11px] font-black ${
                    distributionView === 'report'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-900 text-slate-300'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" /> Document vert
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-auto">
              {!readOnly && (
                <div
                  className={
                    tab === 'distribution' && distributionView === 'input'
                      ? 'min-h-full'
                      : 'hidden'
                  }
                >
                  <FastDirectWorkspace
                    key={session?.id}
                    session={session}
                    user={user}
                    initialData={initialData}
                    embedded
                  />
                </div>
              )}
              {tab === 'distribution' && (readOnly || distributionView === 'report') && (
                <LiveDistributionReport rows={distribution.state.rows || []} teamName={homeName} />
              )}
            </div>
          </div>
        )}


        {tab === 'bench' && (
          <div className="h-full overflow-auto">
            <LiveBenchView
              statsState={stats.state}
              homeTeam={homeTeam}
              awayTeam={awayTeam}
              distributionRows={distribution.state.rows || []}
            />
          </div>
        )}

        {tab === 'tables' && (
          <div className="h-full overflow-auto">
            <LiveAdvancedTables
              statsState={stats.state}
              homeTeam={homeTeam}
              awayTeam={awayTeam}
              readOnly
            />
          </div>
        )}

        {tab === 'compare' && (
          <div className="h-full overflow-auto">
            <LivePlayerComparison statsState={stats.state} homeTeam={homeTeam} />
          </div>
        )}
      </main>

      <div className="sr-only" aria-live="polite">
        {stats.updatedBy
          ? `Dernière saisie statistique par ${stats.updatedBy}`
          : 'Direct synchronisé'}
        {stats.error || distribution.error || ''}
      </div>
    </div>
  );
}

