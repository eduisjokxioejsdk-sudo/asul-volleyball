import React, { useEffect, useMemo, useState } from 'react';
import { GitCompareArrows, ShieldAlert, Users } from 'lucide-react';
import {
  availableSets,
  buildPlayerStats,
  buildTeamConfig,
  currentSet,
  groupPlayersByPosition,
} from '../utils/liveModel';

function displayPct(value) {
  return value == null ? '—' : `${Math.round(value)}%`;
}

function rateTone(value, best, worst, sample) {
  if (value == null || !sample) return 'text-slate-400';
  if (best != null && value === best) return 'text-emerald-300 font-black';
  if (worst != null && value === worst && sample >= 3) return 'text-rose-300 font-black';
  return 'text-slate-100';
}

function evaluateRate(players, selector) {
  const values = players.map(selector).filter((value) => value != null);
  return {
    best: values.length ? Math.max(...values) : null,
    worst: values.length ? Math.min(...values) : null,
  };
}

function MetricHeader({ label, detail }) {
  return (
    <th className="border-l border-slate-800 px-2 py-1.5 text-center">
      <span className="block text-[10px] font-black uppercase tracking-wide text-slate-300">{label}</span>
      {detail && <span className="block text-[9px] font-bold text-slate-500">{detail}</span>}
    </th>
  );
}

function MetricCell({ children, tone = '', strong = false }) {
  return (
    <td className={`border-l border-slate-800 px-2 py-2 text-center font-mono ${strong ? 'font-black' : 'font-semibold'} ${tone}`}>
      {children}
    </td>
  );
}

function PlayerStatus({ player }) {
  return player.starter ? (
    <span className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-black text-emerald-200">
      TERRAIN
    </span>
  ) : (
    <span className="rounded-md border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-[9px] font-black text-slate-300">
      BANC
    </span>
  );
}

const ALL_SKILLS_VISIBLE = {
  reception: true,
  attack: true,
  block: true,
  defense: true,
  serveFaults: true,
  attackFaults: true,
  receptionFaults: true,
  blockFaults: true,
  defenseFaults: true,
  divFaults: true,
};

const ROLE_COMPARISON_LAYOUTS = {
  outside: ALL_SKILLS_VISIBLE,
  middle: { ...ALL_SKILLS_VISIBLE, reception: false, receptionFaults: false },
  opposite: { ...ALL_SKILLS_VISIBLE, reception: false, receptionFaults: false },
  setter: { ...ALL_SKILLS_VISIBLE, reception: false, receptionFaults: false },
  libero: {
    ...ALL_SKILLS_VISIBLE,
    attack: false,
    block: false,
    serveFaults: false,
    attackFaults: false,
    blockFaults: false,
  },
};

export function PositionTable({ players, roleKey = 'outside' }) {
  const layout = ROLE_COMPARISON_LAYOUTS[roleKey] || ALL_SKILLS_VISIBLE;
  const faultColumnCount =
    1 +
    ['serveFaults', 'attackFaults', 'receptionFaults', 'blockFaults', 'defenseFaults', 'divFaults'].filter(
      (key) => layout[key]
    ).length;

  const reception = evaluateRate(players, (player) => player.reception.positivePct);
  const attackKill = evaluateRate(players, (player) => player.attack.killPct);
  const attackEff = evaluateRate(players, (player) => player.attack.efficiency);
  const blockEff = evaluateRate(players, (player) => player.block.efficiency);
  const defense = evaluateRate(players, (player) => player.defense.successPct);
  const diff = evaluateRate(players, (player) => player.differential);

  if (!players.length) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
        Aucun joueur à ce poste. Renseignez le poste des joueurs dans ⚙ Match & joueurs.
      </div>
    );
  }

  return (
    <div className="overflow-auto rounded-2xl border border-slate-800">
      <table
        className="w-full border-collapse text-xs"
        style={{ minWidth: roleKey === 'libero' ? 900 : layout.reception ? 1280 : 1100 }}
      >
        <thead>
          <tr className="bg-slate-900 text-slate-300">
            <th className="px-3 py-2 text-left" rowSpan={2}>Joueur</th>
            <th className="px-2 py-2 text-center" rowSpan={2}>Statut</th>
            {layout.reception && (
              <th className="border-l border-slate-800 px-3 py-1 text-center" colSpan={5}>
                Réception service
              </th>
            )}
            {layout.attack && (
              <th className="border-l border-slate-800 px-3 py-1 text-center" colSpan={6}>
                Attaque
              </th>
            )}
            {layout.block && (
              <th className="border-l border-slate-800 px-3 py-1 text-center" colSpan={4}>
                Bloc
              </th>
            )}
            <th className="border-l border-slate-800 px-3 py-1 text-center" colSpan={4}>
              Défense
            </th>
            <th className="border-l border-slate-800 px-3 py-1 text-center" colSpan={faultColumnCount}>
              Fautes
            </th>
            <th className="border-l border-slate-800 px-3 py-1 text-center" rowSpan={2}>Bilan</th>
          </tr>
          <tr className="bg-slate-900 text-slate-300">
            {layout.reception && (
              <>
                <MetricHeader label="Ballons" />
                <MetricHeader label="#" />
                <MetricHeader label="+" />
                <MetricHeader label="Pos %" />
                <MetricHeader label="Eff %" />
              </>
            )}
            {layout.attack && (
              <>
                <MetricHeader label="Ballons" />
                <MetricHeader label="Pts" />
                <MetricHeader label="/" detail="contrées" />
                <MetricHeader label="=" detail="fautes" />
                <MetricHeader label="% pts" />
                <MetricHeader label="Eff %" />
              </>
            )}
            {layout.block && (
              <>
                <MetricHeader label="Ballons" />
                <MetricHeader label="Pts" />
                <MetricHeader label="=" />
                <MetricHeader label="Eff %" />
              </>
            )}
            <MetricHeader label="Ballons" />
            <MetricHeader label="#" />
            <MetricHeader label="=" />
            <MetricHeader label="Réussite" />
            <MetricHeader label="Total" />
            {layout.serveFaults && <MetricHeader label="Serv." />}
            {layout.attackFaults && <MetricHeader label="Att." />}
            {layout.receptionFaults && <MetricHeader label="Réc." />}
            {layout.blockFaults && <MetricHeader label="Bloc" />}
            {layout.defenseFaults && <MetricHeader label="Déf." />}
            {layout.divFaults && <MetricHeader label="Div." />}
          </tr>
        </thead>
        <tbody>
          {players.map((player) => (
            <tr key={player.number} className="border-t border-slate-800 hover:bg-slate-900/70">
              <td className="px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 min-w-8 items-center justify-center rounded-lg bg-slate-800 px-1 font-mono text-sm font-black text-white">
                    {player.number}
                  </span>
                  <span className="font-bold text-white">{player.name || `Joueur #${player.number}`}</span>
                </div>
              </td>
              <td className="px-2 py-2 text-center"><PlayerStatus player={player} /></td>


              {layout.reception && (
                <>
                  <MetricCell strong>{player.reception.total}</MetricCell>
                  <MetricCell>{player.reception.perfect}</MetricCell>
                  <MetricCell>{player.reception.positive - player.reception.perfect}</MetricCell>
                  <MetricCell tone={rateTone(player.reception.positivePct, reception.best, reception.worst, player.reception.total)}>
                    {displayPct(player.reception.positivePct)}
                  </MetricCell>
                  <MetricCell tone={rateTone(player.reception.efficiency, reception.best, reception.worst, player.reception.total)}>
                    {displayPct(player.reception.efficiency)}
                  </MetricCell>
                </>
              )}
              {layout.attack && (
                <>
                  <MetricCell strong>{player.attack.total}</MetricCell>
                  <MetricCell>{player.attack.kills}</MetricCell>
                  <MetricCell>{player.attack.blocked}</MetricCell>
                  <MetricCell>{player.attack.errors}</MetricCell>
                  <MetricCell tone={rateTone(player.attack.killPct, attackKill.best, attackKill.worst, player.attack.total)}>
                    {displayPct(player.attack.killPct)}
                  </MetricCell>
                  <MetricCell tone={rateTone(player.attack.efficiency, attackEff.best, attackEff.worst, player.attack.total)}>
                    {displayPct(player.attack.efficiency)}
                  </MetricCell>
                </>
              )}
              {layout.block && (
                <>
                  <MetricCell strong>{player.block.total}</MetricCell>
                  <MetricCell>{player.block.points}</MetricCell>
                  <MetricCell>{player.block.errors}</MetricCell>
                  <MetricCell tone={rateTone(player.block.efficiency, blockEff.best, blockEff.worst, player.block.total)}>
                    {displayPct(player.block.efficiency)}
                  </MetricCell>
                </>
              )}
              <MetricCell strong>{player.defense.total}</MetricCell>
              <MetricCell>{player.defense.perfect}</MetricCell>
              <MetricCell>{player.defense.errors}</MetricCell>
              <MetricCell tone={rateTone(player.defense.successPct, defense.best, defense.worst, player.defense.total)}>
                {displayPct(player.defense.successPct)}
              </MetricCell>
              <MetricCell strong>{player.faults.total}</MetricCell>
              {layout.serveFaults && <MetricCell>{player.faults.serve}</MetricCell>}
              {layout.attackFaults && <MetricCell>{player.faults.attack}</MetricCell>}
              {layout.receptionFaults && <MetricCell>{player.faults.reception}</MetricCell>}
              {layout.blockFaults && <MetricCell>{player.faults.block}</MetricCell>}
              {layout.defenseFaults && <MetricCell>{player.faults.defense}</MetricCell>}
              {layout.divFaults && <MetricCell>{player.faults.other}</MetricCell>}
              <MetricCell tone={rateTone(player.differential, diff.best, diff.worst, 1)}>
                {player.differential > 0 ? `+${player.differential}` : player.differential}
              </MetricCell>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}



export default function LivePlayerComparison({ statsState, homeTeam = null }) {
  const initialSet = String(currentSet(statsState));
  const [selectedSet, setSelectedSet] = useState(initialSet);
  const [activeRole, setActiveRole] = useState('outside');
  const sets = useMemo(() => availableSets(statsState), [statsState]);
  const liveSet = currentSet(statsState);

  useEffect(() => {
    setSelectedSet(String(liveSet));
  }, [liveSet]);

  const config = useMemo(
    () => buildTeamConfig(statsState?.players || [], homeTeam),
    [homeTeam, statsState?.players]
  );

  const players = useMemo(() => {
    const raw = buildPlayerStats(
      statsState,
      'home',
      selectedSet === 'all' ? 'all' : Number(selectedSet),
      config.roster
    );
    const byNumber = new Map(config.roster.map((player) => [player.number, player]));
    return raw.map((player) => {
      const rosterPlayer = byNumber.get(player.number);
      return {
        ...player,
        name: player.name || rosterPlayer?.name || '',
        role: rosterPlayer?.role || player.role,
        starter: rosterPlayer?.starter ?? player.starter,
        onCourt: rosterPlayer?.starter ?? player.onCourt,
      };
    });
  }, [config.roster, selectedSet, statsState]);

  const groups = useMemo(() => groupPlayersByPosition(players), [players]);
  const activeGroup = groups.find((group) => group.key === activeRole) || groups[0];
  const starters = players.filter((player) => player.starter).length;
  const teamName = statsState?.match?.us || homeTeam?.name || 'Notre équipe';
  const hasActions = (statsState?.actions || []).length > 0;
  const activeLayout = ROLE_COMPARISON_LAYOUTS[activeRole] || ALL_SKILLS_VISIBLE;
  const watchItems = useMemo(() => {
    const rows = activeGroup?.players || [];
    const items = [];
    const attackers = rows.filter((player) => player.attack.total >= 3);
    if (activeLayout.attack && attackers.length) {
      const player = [...attackers].sort(
        (a, b) => (a.attack.efficiency ?? 0) - (b.attack.efficiency ?? 0)
      )[0];
      if ((player.attack.efficiency ?? 0) <= 10) {
        items.push({
          key: 'attack',
          tone: 'rose',
          label: 'Attaque à surveiller',
          player,
          value: displayPct(player.attack.efficiency),
          detail: `${player.attack.total} attaques`,
        });
      }
    }
    const receivers = rows.filter((player) => player.reception.total >= 3);
    if (activeLayout.reception && receivers.length) {
      const player = [...receivers].sort(
        (a, b) => (a.reception.positivePct ?? 100) - (b.reception.positivePct ?? 100)
      )[0];
      if ((player.reception.positivePct ?? 100) <= 45) {
        items.push({
          key: 'reception',
          tone: 'amber',
          label: 'Réception à protéger',
          player,
          value: displayPct(player.reception.positivePct),
          detail: `${player.reception.total} réceptions`,
        });
      }
    }
    const faultLeader = [...rows].sort((a, b) => b.faults.total - a.faults.total)[0];
    if (faultLeader && faultLeader.faults.total >= 3) {
      items.push({
        key: 'faults',
        tone: 'rose',
        label: 'Fautes à réduire',
        player: faultLeader,
        value: `${faultLeader.faults.total}`,
        detail: `sur ${selectedSet === 'all' ? 'le match' : `le set ${selectedSet}`}`,
      });
    }
    return items.slice(0, 3);
  }, [activeGroup, activeLayout, selectedSet]);

  return (
    <div className="flex h-full flex-col overflow-auto bg-slate-950 p-3 text-slate-100">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <GitCompareArrows className="h-5 w-5 text-violet-300" />
            <h2 className="text-lg font-black text-white">Comparatif par poste</h2>
          </div>
          <p className="text-xs font-semibold text-slate-400">
            {teamName} · comparaison des joueurs pour préparer les changements
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {sets.map((setNumber) => (
            <button
              key={setNumber}
              type="button"
              onClick={() => setSelectedSet(String(setNumber))}
              className={`h-9 rounded-xl border px-3 text-xs font-black ${
                selectedSet === String(setNumber)
                  ? 'border-violet-300 bg-violet-500 text-white'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              Set {setNumber}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelectedSet('all')}
            className={`h-9 rounded-xl border px-3 text-xs font-black ${
              selectedSet === 'all'
                ? 'border-violet-300 bg-violet-500 text-white'
                : 'border-slate-700 bg-slate-900 text-slate-300'
            }`}
          >
            Match
          </button>
        </div>
      </header>

      <div className={`my-3 grid grid-cols-3 gap-2 ${groups.some((group) => group.key === 'unassigned') ? 'sm:grid-cols-6' : 'sm:grid-cols-5'}`}>
        {groups.map((group) => {
          const active = group.key === activeGroup?.key;
          return (
            <button
              key={group.key}
              type="button"
              onClick={() => setActiveRole(group.key)}
              className={`rounded-2xl border-2 px-2 py-2.5 transition active:scale-95 ${
                active
                  ? 'border-violet-300 bg-violet-500 text-white'
                  : 'border-slate-800 bg-slate-900 text-slate-200'
              }`}
            >
              <span className="block text-sm font-black">{group.label}</span>
              <span className={`mt-0.5 block text-[10px] font-bold ${active ? 'text-violet-100' : 'text-slate-500'}`}>
                {group.players.length} joueur{group.players.length > 1 ? 's' : ''}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
          <Users className="h-4 w-4 text-violet-300" />
          {activeGroup?.fullLabel || 'Poste'} · {starters} titulaire{starters > 1 ? 's' : ''}
        </div>
        <span className="text-[11px] font-semibold text-slate-500">
          {selectedSet === 'all' ? 'Cumul du match' : `Statistiques du set ${selectedSet}`}
        </span>
      </div>

      {watchItems.length > 0 && hasActions && (
        <div className="mb-3 grid gap-2 md:grid-cols-3">
          {watchItems.map((item) => (
            <div
              key={item.key}
              className={`rounded-2xl border p-2.5 ${
                item.tone === 'rose'
                  ? 'border-rose-500/50 bg-rose-950/40'
                  : 'border-amber-500/50 bg-amber-950/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wide text-slate-300">
                  {item.label}
                </span>
                <span className="font-mono text-xl font-black text-white">{item.value}</span>
              </div>
              <div className="mt-0.5 truncate text-[11px] font-bold text-slate-400">
                #{item.player.number} {item.player.name || ''} · {item.detail}
              </div>
            </div>
          ))}
        </div>
      )}

      {!hasActions ? (
        <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
          Les comparaisons apparaîtront après les premières actions de Match live.
        </div>
      ) : (
        <>
          {groups.some((group) => group.key === 'unassigned' && group.players.length) && (
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] font-bold text-amber-200">
              <ShieldAlert className="h-4 w-4" />
              Des joueurs n’ont pas encore de poste : complétez-les dans ⚙ Match & joueurs.
            </div>
          )}
          <PositionTable players={activeGroup?.players || []} roleKey={activeRole} />
          <p className="mt-2 text-[10px] font-semibold text-slate-500">
            Vert = meilleure valeur du poste, rouge = valeur à surveiller. Une efficacité n’est
            affichée que lorsque des ballons ont été saisis.
          </p>
        </>
      )}
    </div>
  );
}

