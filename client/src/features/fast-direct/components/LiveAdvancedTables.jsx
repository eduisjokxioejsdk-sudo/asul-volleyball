import React, { useMemo, useState } from 'react';
import { BarChart3, MessageSquareWarning } from 'lucide-react';
import MatchReportFull from '../../../components/MatchReportFull';
import { computeScouting } from '../../../utils/scouting';
import {
  availableSets,
  buildAdvancedActions,
  buildTeamConfig,
} from '../utils/liveModel';

const SUPPORTED_TABS = [
  'synthese',
  'service',
  'reception',
  'attaque',
  'contre',
  'defense',
  'zones',
  'classements',
  'parette',
  'joueurs',
];

/**
 * Tableaux du Direct avancé, recalculés depuis Match live. Les rapports qui
 * nécessitent un enchaînement de point ou un codage DataVolley plus détaillé
 * sont masqués au lieu d'afficher des valeurs nulles trompeuses.
 */
export default function LiveAdvancedTables({
  statsState,
  homeTeam,
  awayTeam,
  readOnly = true,
}) {
  const [activeSets, setActiveSets] = useState([]);
  const sets = useMemo(() => availableSets(statsState), [statsState]);
  const homeConfig = useMemo(
    () => buildTeamConfig(statsState?.players || [], homeTeam),
    [statsState?.players, homeTeam]
  );
  const awayConfig = useMemo(
    () => buildTeamConfig(statsState?.opp || [], awayTeam),
    [statsState?.opp, awayTeam]
  );
  const actions = useMemo(() => buildAdvancedActions(statsState), [statsState]);
  const setMap = useMemo(
    () => new Map(actions.map((action) => [action.uid, action.set_number])),
    [actions]
  );

  const report = useMemo(
    () =>
      computeScouting({
        actions,
        homeConfig,
        awayConfig,
        homeName: statsState?.match?.us || homeTeam?.name || 'Notre équipe',
        awayName: statsState?.match?.opp || awayTeam?.name || 'Adversaire',
        sets: activeSets,
        setMap,
      }),
    [actions, activeSets, awayConfig, awayTeam, homeConfig, homeTeam, setMap, statsState]
  );

  const toggleSet = (value) => {
    if (!value) {
      setActiveSets([]);
      return;
    }
    setActiveSets((previous) =>
      previous.includes(value)
        ? previous.filter((item) => item !== value)
        : [...previous, value].sort((a, b) => a - b)
    );
  };

  return (
    <div className="flex h-full flex-col overflow-auto bg-slate-950 p-3 text-slate-100">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-sky-300" />
            <h2 className="text-lg font-black text-white">Tableaux du Direct avancé</h2>
          </div>
          <p className="text-xs font-semibold text-slate-400">
            {actions.length} actions converties · formules et ventilations du rapport avancé
          </p>
        </div>
        <span className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-black text-amber-200">
          {readOnly ? 'Lecture seule' : 'Consultation'}
        </span>
      </header>

      {actions.length === 0 ? (
        <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
          Aucune action dans Match live : les tableaux se rempliront automatiquement.
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-2">
          <MatchReportFull
            report={report}
            context="live"
            sets={sets}
            activeSets={activeSets}
            onToggleSet={toggleSet}
            rawActions={actions}
            distributionContext={{ setMap }}
            initialSide="home"
            allowedTabs={SUPPORTED_TABS}
          />
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-[11px] font-semibold text-slate-400">
            <MessageSquareWarning className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
            Les tableaux reposant sur des données non saisies dans Match live
            (combinaisons, nombre de contreurs, side-out détaillé) sont masqués.
          </div>
        </div>
      )}
    </div>
  );
}
