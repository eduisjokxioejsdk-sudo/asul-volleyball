import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeftRight,
  Crosshair,
  RefreshCcw,
  RotateCcw,
  RotateCw,
  Settings2,
  Sparkles,
  Undo2,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import { insideCourt } from '../../../utils/courtGeometry';
import { COURT_POSITIONS } from '../../../utils/rotation';
import {
  FIXED_ATTACK_ORIGINS_LOCAL,
  ROTATION_CYCLE,
  buildStandard51Lineup,
  courtSideForTeam,
  isPointInServiceZone,
  isPointInsideHalf,
  isPointOnNet,
  localToSvg,
} from '../utils/worldPositions';
import {
  adjustTeamScore,
  applyMatchLineupSetup,
  applyTeamSubstitution,
  computeCourtViewModel,
  ensureClickScoutState,
  manualRotateTeam,
  recordAttack,
  recordDirectFault,
  recordServeAndReception,
  recordServeFault,
  replayCurrentRally,
  setServingTeam,
  startNextSet,
  toggleCourtSides,
  undoClickScout,
  updateServerStartPoint,
  updateServerType,
} from '../utils/clickScoutEngine';
import { buildTeamStatsQuickSummary } from '../utils/clickScoutSummary';
import ClickAndScoutCourt from './ClickAndScoutCourt';

const ROLE_OPTIONS = [
  { value: 'setter', label: 'Passeur (P)' },
  { value: 'outside', label: 'R4 (Récep-Att)' },
  { value: 'middle', label: 'Central (C)' },
  { value: 'opposite', label: 'Pointu (Pt)' },
  { value: 'libero', label: 'Libéro (L)' },
  { value: 'universal', label: 'Polyvalent' },
];

const ATTACK_SLOTS_BAR = [
  { key: '4', label: 'Aile 4' },
  { key: '3', label: 'Centre' },
  { key: '2', label: 'Aile 2' },
  { key: 'pipe', label: 'Pipe' },
  { key: 'back1', label: 'Arr. 2/1' },
];

function playerNum(p) {
  return Number(p?.num ?? p?.number ?? 0) || 0;
}

export default function ClickAndScoutView({
  statsState,
  onUpdateState,
  homeTeam = null,
  awayTeam = null,
  session = null,
  onOpenGamePlan = null,
  onSwitchClassicMode = null,
}) {
  const readyState = useMemo(
    () => ensureClickScoutState(statsState, { homeTeam, awayTeam, session }),
    [statsState, homeTeam, awayTeam, session]
  );

  // Initialise une seule fois `clickScout` dans l'état partagé si absent
  useEffect(() => {
    if (!statsState?.clickScout?.initialized && onUpdateState) {
      onUpdateState(readyState);
    }
  }, [onUpdateState, readyState, statsState?.clickScout?.initialized]);

  const viewModel = useMemo(() => computeCourtViewModel(readyState), [readyState]);
  const { isPreServe, serverCtx, homeTokens, awayTokens } = viewModel;
  const cs = readyState.clickScout;

  // États transitoires d'interaction tactile en cours de geste
  const [pendingServe, setPendingServe] = useState(null); // { impactPoint, receiverToken }
  const [selectedAttacker, setSelectedAttacker] = useState(null); // token
  const [attackSlotOverride, setAttackSlotOverride] = useState(null); // '4'|'3'|'2'|'pipe'|'back1'
  const [pendingAttack, setPendingAttack] = useState(null); // { attacker, startPoint, endPoint, zoneKind }
  const [faultPickerTeam, setFaultPickerTeam] = useState(null); // 'home' | 'away' | null
  const [subModalTeam, setSubModalTeam] = useState(null); // 'home' | 'away' | null
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [confirmEndSet, setConfirmEndSet] = useState(false);
  const [lastTrajectory, setLastTrajectory] = useState(null);

  // Réinitialise les sélections transitoires quand la phase ou le rallyId change
  useEffect(() => {
    setPendingServe(null);
    setSelectedAttacker(null);
    setAttackSlotOverride(null);
    setPendingAttack(null);
    setFaultPickerTeam(null);
  }, [cs.rallyId, cs.rallyPhase, cs.servingTeam]);

  const curSet = readyState.match.set || 1;
  const curScore = readyState.match.scores?.[curSet - 1] || { u: 0, o: 0 };
  const homeName = readyState.match.us || 'Notre équipe';
  const awayName = readyState.match.opp || 'Adversaire';

  const leftTeamKey = cs.courtFlipped ? 'away' : 'home';
  const rightTeamKey = cs.courtFlipped ? 'home' : 'away';

  const quickSummary = useMemo(
    () => buildTeamStatsQuickSummary(readyState, curSet),
    [readyState, curSet]
  );

  // Micro-indice en direct sur les habitudes du serveur adverse lorsqu'il s'apprête à servir
  const opponentServerHint = useMemo(() => {
    if (!isPreServe || serverCtx.servingTeam !== 'away') return null;
    const srvActs = (readyState.oact || []).filter(
      (a) => a?.k === 'S' && Number(a?.num) === Number(serverCtx.serverNum)
    );
    if (srvActs.length < 2) return null;
    const zones = {};
    let aces = 0;
    let floats = 0;
    srvActs.forEach((a) => {
      if (a.r === 'S#') aces += 1;
      if (a.serve_type === 'float') floats += 1;
      if (a.r !== 'S=' && a.end_zone) {
        zones[a.end_zone] = (zones[a.end_zone] || 0) + 1;
      }
    });
    const topZone = Object.entries(zones).sort((a, b) => b[1] - a[1])[0];
    const typeText =
      floats > srvActs.length / 2
        ? 'Flottant'
        : 'Smashé';
    return `Tendance Adv #${serverCtx.serverNum} : ${srvActs.length} serv. (${typeText}${topZone ? ` · Z${topZone[0]} ${topZone[1]}/${srvActs.length}` : ''}${aces ? ` · ${aces} Ace` : ''})`;
  }, [isPreServe, readyState.oact, serverCtx.serverNum, serverCtx.servingTeam]);

  const activeAttackOrigin = useMemo(() => {
    if (!selectedAttacker) return null;
    const slotKey = attackSlotOverride || selectedAttacker.attackSlot || '4';
    const meta = FIXED_ATTACK_ORIGINS_LOCAL[slotKey] || FIXED_ATTACK_ORIGINS_LOCAL['4'];
    const side = courtSideForTeam(selectedAttacker.teamKey, cs.courtFlipped);
    return {
      slotKey,
      label: meta.label,
      point: localToSvg(meta, side),
    };
  }, [attackSlotOverride, cs.courtFlipped, selectedAttacker]);

  const commit = (nextState) => {
    if (nextState && onUpdateState) {
      onUpdateState(nextState);
    }
  };

  // --- GESTION DES TAPS SUR LE TERRAIN HORIZONTAL ---
  const handleCourtPointTap = (pt) => {
    setFaultPickerTeam(null);

    if (isPreServe) {
      // 1. Clic dans la zone de service derrière la ligne de fond du serveur = met à jour le point de départ mémorisé
      if (isPointInServiceZone(pt, serverCtx.serveCourtSide)) {
        commit(updateServerStartPoint(readyState, pt));
        return;
      }

      // 2. Clic sur le filet ou hors-limites (OUT) = faute directe de service S= automatique
      const insideRecHalf = isPointInsideHalf(pt, serverCtx.receiveCourtSide);
      if (isPointOnNet(pt) || !insideCourt(pt) || !insideRecHalf) {
        setLastTrajectory({
          start: serverCtx.startSvg,
          end: pt,
          color: '#ef4444',
          dashed: serverCtx.serveType === 'float',
        });
        commit(recordServeFault(readyState, pt));
        return;
      }

      // 3. Clic à l'intérieur du demi-terrain des réceptionneurs = pose le point d'impact précis du service
      setPendingServe({
        impactPoint: pt,
        receiverToken: null,
      });
      return;
    }

    // EN COURS D'ÉCHANGE (`IN_RALLY`) : si un attaquant est sélectionné, ce clic est le point d'arrivée de l'attaque
    if (selectedAttacker && activeAttackOrigin) {
      const attackerSide = courtSideForTeam(selectedAttacker.teamKey, cs.courtFlipped);
      const targetSide = attackerSide === 'left' ? 'right' : 'left';
      let zoneKind = 'in';
      if (isPointOnNet(pt) || isPointInsideHalf(pt, attackerSide)) {
        zoneKind = 'net';
      } else if (!isPointInsideHalf(pt, targetSide)) {
        zoneKind = 'out';
      }
      setPendingAttack({
        attacker: {
          ...selectedAttacker,
          attackSlot: activeAttackOrigin.slotKey,
          attackOriginLabel: activeAttackOrigin.label,
        },
        startPoint: activeAttackOrigin.point,
        endPoint: pt,
        zoneKind,
      });
    }
  };

  // --- GESTION DES TAPS SUR LES RONDS DES JOUEURS ---
  const handlePlayerTokenTap = (token, tapPt) => {
    setFaultPickerTeam(null);

    if (isPreServe) {
      // Clic sur un joueur de l'équipe en réception -> sélectionne le réceptionneur (et l'arrivée si pas déjà cliquée)
      if (token.teamKey === serverCtx.receivingTeam) {
        setPendingServe((prev) => ({
          impactPoint: prev?.impactPoint || { x: token.x, y: token.y },
          receiverToken: token,
        }));
        return;
      }
      // Clic sur le serveur dans la zone de service -> met à jour son départ s'il est hors-terrain
      if (token.isServer && tapPt && isPointInServiceZone(tapPt, serverCtx.serveCourtSide)) {
        commit(updateServerStartPoint(readyState, tapPt));
      }
      return;
    }

    // EN COURS D'ÉCHANGE (`IN_RALLY`) :
    // Si un attaquant était déjà sélectionné et que l'on clique dans le camp ADVERSE (même sur un défenseur adverse !),
    // c'est le point d'arrivée de l'attaque sur ce défenseur !
    if (selectedAttacker && token.teamKey !== selectedAttacker.teamKey && activeAttackOrigin) {
      const impactPt = tapPt || { x: token.x, y: token.y };
      setPendingAttack({
        attacker: {
          ...selectedAttacker,
          attackSlot: activeAttackOrigin.slotKey,
          attackOriginLabel: activeAttackOrigin.label,
        },
        startPoint: activeAttackOrigin.point,
        endPoint: impactPt,
        zoneKind: 'in',
      });
      return;
    }

    // Sinon (aucun attaquant sélectionné, ou clic sur un coéquipier pour changer d'attaquant) : sélectionne l'attaquant !
    setPendingAttack(null);
    setAttackSlotOverride(null);
    setSelectedAttacker(token);
  };

  const handleChooseReceptionEval = (recEval) => {
    if (!pendingServe?.receiverToken) return;
    const endPt = pendingServe.impactPoint || {
      x: pendingServe.receiverToken.x,
      y: pendingServe.receiverToken.y,
    };
    setLastTrajectory({
      start: serverCtx.startSvg,
      end: endPt,
      color: recEval === '=' ? '#10b981' : '#38bdf8',
      dashed: serverCtx.serveType === 'float',
    });
    const next = recordServeAndReception(readyState, {
      endSvgPoint: endPt,
      receiverNum: pendingServe.receiverToken.number,
      recEval,
    });
    setPendingServe(null);
    commit(next);
  };

  const handleQuickUntouchedAce = () => {
    if (!pendingServe?.impactPoint) return;
    const recTokens = serverCtx.receivingTeam === 'away' ? awayTokens : homeTokens;
    let closest = recTokens[0];
    let bestDist = Infinity;
    recTokens.forEach((t) => {
      if (!t?.number) return;
      const d = Math.hypot(t.x - pendingServe.impactPoint.x, t.y - pendingServe.impactPoint.y);
      if (d < bestDist) {
        bestDist = d;
        closest = t;
      }
    });
    setLastTrajectory({
      start: serverCtx.startSvg,
      end: pendingServe.impactPoint,
      color: '#10b981',
      dashed: serverCtx.serveType === 'float',
    });
    const next = recordServeAndReception(readyState, {
      endSvgPoint: pendingServe.impactPoint,
      receiverNum: closest?.number || 1,
      recEval: '=',
    });
    setPendingServe(null);
    commit(next);
  };

  const handleChooseAttackEval = (attEval) => {
    if (!pendingAttack?.attacker) return;
    setLastTrajectory({
      start: pendingAttack.startPoint,
      end: pendingAttack.endPoint,
      color: attEval === '#' ? '#10b981' : ['=', '/'].includes(attEval) ? '#ef4444' : '#fbbf24',
      dashed: false,
    });
    const next = recordAttack(readyState, {
      attackerTeam: pendingAttack.attacker.teamKey,
      attackerNum: pendingAttack.attacker.number,
      attackSlot: pendingAttack.attacker.attackSlot,
      startSvgOverride: pendingAttack.startPoint,
      endSvgPoint: pendingAttack.endPoint,
      evaluation: attEval,
    });
    setPendingAttack(null);
    setSelectedAttacker(null);
    setAttackSlotOverride(null);
    commit(next);
  };

  // Liste des 5 dernières actions combinées (Nous + Adv)
  const recentActions = useMemo(() => {
    const homeList = (readyState.actions || []).map((a) => ({ ...a, side: 'home' }));
    const awayList = (readyState.oact || []).map((a) => ({ ...a, side: 'away' }));
    return [...homeList, ...awayList].slice(-5).reverse();
  }, [readyState.actions, readyState.oact]);

  const lastUndoLabel =
    cs.history?.length > 0 ? cs.history[cs.history.length - 1]?.label : '';

  // Texte d'instruction contextuel dynamique
  const guidanceText = useMemo(() => {
    if (isPreServe) {
      const srvTeamLabel = serverCtx.servingTeam === 'away' ? awayName : homeName;
      if (pendingServe?.receiverToken) {
        return `Notez la réception de #${pendingServe.receiverToken.number} (note automatiquement le service de #${serverCtx.serverNum})`;
      }
      if (pendingServe?.impactPoint) {
        return `Impact posé : touchez le rond du joueur qui réceptionne (ou Ace sans touche)`;
      }
      if (!serverCtx.hasMemorizedServe) {
        return `1er service de ${srvTeamLabel} #${serverCtx.serverNum} : choisissez Smashé/Flottant, touchez son départ derrière la ligne, puis le rond du réceptionneur`;
      }
      return `Service ${srvTeamLabel} #${serverCtx.serverNum} (${serverCtx.serveType === 'float' ? 'Flottant' : 'Smashé'}) : touchez le rond du réceptionneur (ou un point précis sur le terrain)`;
    }
    if (pendingAttack?.endPoint) {
      return `Notez l'attaque de #${pendingAttack.attacker?.number}`;
    }
    if (selectedAttacker) {
      return `Attaque #${selectedAttacker.number} (${activeAttackOrigin?.label || 'Départ fixe'}) : touchez uniquement le point d'arrivée sur le terrain adverse`;
    }
    return `Échange en cours : touchez le rond de l'attaquant qui a le ballon (ou Faute diverse)`;
  }, [
    activeAttackOrigin?.label,
    awayName,
    homeName,
    isPreServe,
    pendingAttack,
    pendingServe,
    selectedAttacker,
    serverCtx,
  ]);

  const renderTeamWing = (teamKey) => {
    const isHome = teamKey === 'home';
    const teamName = isHome ? homeName : awayName;
    const scoreVal = isHome ? curScore.u : curScore.o;
    const setterPos = isHome ? cs.homeSetterPos : cs.awaySetterPos;
    const tokens = isHome ? homeTokens : awayTokens;
    const isServingNow = cs.servingTeam === teamKey;
    const sum = isHome ? quickSummary.home : quickSummary.away;
    const liberoToken = tokens.find((t) => t.isLibero && t.replacedNumber);

    return (
      <aside
        className={`flex h-full w-[186px] shrink-0 flex-col justify-between border-slate-800 bg-slate-900/95 p-2 xl:w-[210px] ${
          teamKey === leftTeamKey ? 'border-r' : 'border-l'
        }`}
      >
        {/* Bloc haut : identité équipe + score + rotation + possession service */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-1">
            <span
              className={`truncate text-xs font-black uppercase tracking-wider ${
                isHome ? 'text-amber-300' : 'text-sky-300'
              }`}
            >
              {teamName}
            </span>
            <button
              type="button"
              onClick={() => commit(setServingTeam(readyState, teamKey))}
              title="Attribuer le service à cette équipe"
              className={`border px-1.5 py-0.5 text-[9px] font-black uppercase ${
                isServingNow
                  ? 'border-amber-300 bg-amber-400 text-slate-950'
                  : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              {isServingNow ? '● Service' : 'Récep'}
            </button>
          </div>

          {/* Score + ajustement rapide */}
          <div className="grid grid-cols-[32px_1fr_32px] items-center border border-slate-800 bg-slate-950">
            <button
              type="button"
              onClick={() => commit(adjustTeamScore(readyState, teamKey, -1))}
              className="h-9 text-sm font-black text-slate-400 hover:bg-slate-800 hover:text-white"
              title="Retirer 1 point"
            >
              −
            </button>
            <div
              className={`text-center font-mono text-2xl font-black ${
                isHome ? 'text-amber-200' : 'text-sky-200'
              }`}
            >
              {scoreVal}
            </div>
            <button
              type="button"
              onClick={() => commit(adjustTeamScore(readyState, teamKey, 1))}
              className="h-9 text-sm font-black text-slate-300 hover:bg-slate-800 hover:text-white"
              title="Ajouter 1 point"
            >
              +
            </button>
          </div>

          {/* Rotation P1..P6 + boutons tourner */}
          <div className="flex items-center justify-between border border-slate-800 bg-slate-950 px-2 py-1">
            <span className="text-[10px] font-bold uppercase text-slate-400">Rotation</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => commit(manualRotateTeam(readyState, teamKey, -1))}
                className="flex h-6 w-6 items-center justify-center border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"
                title="Rotation inverse"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
              <strong className="min-w-[28px] text-center font-mono text-sm font-black text-white">
                {setterPos}
              </strong>
              <button
                type="button"
                onClick={() => commit(manualRotateTeam(readyState, teamKey, 1))}
                className="flex h-6 w-6 items-center justify-center border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800"
                title="Tourner (horaire)"
              >
                <RotateCw className="h-3 w-3" />
              </button>
            </div>
          </div>

          {liberoToken && (
            <div className="border border-rose-500/30 bg-rose-950/30 px-2 py-0.5 text-[10px] font-bold text-rose-200">
              Lib #{liberoToken.number} ⇄ Central #{liberoToken.replacedNumber}
            </div>
          )}

          {/* Contrôles du serveur actif si cette équipe sert */}
          {isPreServe && isServingNow && (
            <div className="flex flex-col gap-1.5 border border-amber-400/50 bg-amber-950/20 p-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase text-amber-200">
                  Serveur #{serverCtx.serverNum}
                </span>
                <span
                  className={`text-[9px] font-black ${
                    serverCtx.hasMemorizedServe ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  {serverCtx.hasMemorizedServe ? 'Départ OK' : '1er départ'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => commit(updateServerType(readyState, 'smashed'))}
                  className={`h-8 border text-[10px] font-black uppercase transition ${
                    serverCtx.serveType === 'smashed'
                      ? 'border-amber-200 bg-amber-400 text-slate-950'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  Smashé
                </button>
                <button
                  type="button"
                  onClick={() => commit(updateServerType(readyState, 'float'))}
                  className={`h-8 border text-[10px] font-black uppercase transition ${
                    serverCtx.serveType === 'float'
                      ? 'border-sky-200 bg-sky-400 text-slate-950'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  Flottant
                </button>
              </div>
              <button
                type="button"
                onClick={() => commit(recordServeFault(readyState, null))}
                className="h-8 border border-rose-500/60 bg-rose-950/60 text-[10px] font-black uppercase text-rose-200 hover:bg-rose-900/70 active:scale-95"
              >
                S= Faute service
              </button>
            </div>
          )}
        </div>

        {/* Bloc central : les 2 boutons obligatoires par équipe (Changement & Faute diverse) */}
        <div className="my-1.5 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => {
              setFaultPickerTeam(null);
              setSubModalTeam(teamKey);
            }}
            className="flex h-11 w-full items-center justify-center gap-1.5 border border-amber-500/50 bg-amber-500/15 px-2 text-xs font-black uppercase text-amber-100 hover:bg-amber-500/25 active:scale-95"
          >
            <ArrowLeftRight className="h-4 w-4 shrink-0 text-amber-300" />
            Changement
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() =>
                setFaultPickerTeam((prev) => (prev === teamKey ? null : teamKey))
              }
              className={`flex h-11 w-full items-center justify-center gap-1.5 border px-2 text-xs font-black uppercase transition active:scale-95 ${
                faultPickerTeam === teamKey
                  ? 'border-rose-200 bg-rose-600 text-white'
                  : 'border-rose-500/60 bg-rose-600/20 text-rose-100 hover:bg-rose-600/35'
              }`}
            >
              <AlertOctagon className="h-4 w-4 shrink-0" />
              Faute diverse
            </button>

            {/* Sélecteur éclair 1-tap pour attribuer la faute diverse à l'équipe ou à un des 6 joueurs */}
            {faultPickerTeam === teamKey && (
              <div className="mt-1 border border-rose-400 bg-slate-950 p-1.5 shadow-xl">
                <div className="mb-1 text-[9px] font-black uppercase text-rose-200">
                  Qui fait la faute ? (+1 adv)
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFaultPickerTeam(null);
                    commit(recordDirectFault(readyState, { faultTeam: teamKey }));
                  }}
                  className="mb-1 h-8 w-full border border-rose-300 bg-rose-600 text-[10px] font-black uppercase text-white hover:bg-rose-500"
                >
                  Équipe (Filet / Pos / 2T)
                </button>
                <div className="grid grid-cols-3 gap-1">
                  {tokens
                    .filter((t) => t.number)
                    .map((t) => (
                      <button
                        key={t.position}
                        type="button"
                        onClick={() => {
                          setFaultPickerTeam(null);
                          commit(
                            recordDirectFault(readyState, {
                              faultTeam: teamKey,
                              playerNum: t.number,
                            })
                          );
                        }}
                        className="h-8 border border-slate-700 bg-slate-900 font-mono text-xs font-black text-rose-200 hover:border-rose-400 hover:bg-rose-950"
                      >
                        #{t.number}
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Bloc bas : mini-compteurs temps réel du set */}
        <div className="border border-slate-800 bg-slate-950 p-1.5 text-[10px]">
          <div className="flex justify-between font-bold text-slate-400">
            <span>Att eff.</span>
            <strong className="font-mono text-slate-200">{sum.attackEff}</strong>
          </div>
          <div className="flex justify-between font-bold text-slate-400">
            <span>Récep +</span>
            <strong className="font-mono text-slate-200">{sum.recPos}</strong>
          </div>
          <div className="flex justify-between font-bold text-slate-400">
            <span>Fautes dir.</span>
            <strong className="font-mono text-rose-300">{sum.faults}</strong>
          </div>
        </div>
      </aside>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* BARRE DE COMMANDE SUPÉRIEURE ULTRA-COMPACTE */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 bg-slate-900 px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {readyState.match.scores.map((sc, idx) => {
            const sNum = idx + 1;
            const active = curSet === sNum;
            return (
              <button
                key={sNum}
                type="button"
                onClick={() =>
                  commit({
                    ...readyState,
                    match: { ...readyState.match, set: sNum },
                  })
                }
                className={`h-8 border px-2 text-[11px] font-black ${
                  active
                    ? 'border-amber-300 bg-amber-400 text-slate-950'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                S{sNum} ({sc.u}-{sc.o})
              </button>
            );
          })}

          {readyState.match.scores.length < 5 && curSet === readyState.match.scores.length && (
            <button
              type="button"
              onClick={() => {
                if (!confirmEndSet) {
                  setConfirmEndSet(true);
                  window.setTimeout(() => setConfirmEndSet(false), 3500);
                  return;
                }
                setConfirmEndSet(false);
                commit(startNextSet(readyState));
              }}
              className={`h-8 border px-2.5 text-[11px] font-black ${
                confirmEndSet
                  ? 'border-emerald-200 bg-emerald-500 text-slate-950'
                  : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              {confirmEndSet ? `Confirmer fin S${curSet} ?` : `Fin Set ${curSet}`}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => commit(toggleCourtSides(readyState))}
            className="flex h-8 items-center gap-1 border border-slate-700 bg-slate-950 px-2 text-[11px] font-bold text-slate-200 hover:bg-slate-800"
            title="Inverser la gauche et la droite du terrain"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-amber-300" />
            Côtés
          </button>

          {!isPreServe && (
            <button
              type="button"
              onClick={() => commit(replayCurrentRally(readyState))}
              className="flex h-8 items-center gap-1 border border-sky-500/50 bg-sky-500/15 px-2 text-[11px] font-black text-sky-200 hover:bg-sky-500/25"
              title="Balle à rejouer (efface le point en cours sans changer le score)"
            >
              <RefreshCcw className="h-3.5 w-3.5" />
              À rejouer
            </button>
          )}

          <button
            type="button"
            disabled={!cs.history?.length}
            onClick={() => commit(undoClickScout(readyState))}
            className="flex h-8 items-center gap-1 border border-slate-700 bg-slate-950 px-2.5 text-[11px] font-black text-slate-100 hover:bg-slate-800 disabled:opacity-35"
            title="Annuler la dernière saisie"
          >
            <Undo2 className="h-3.5 w-3.5 text-amber-300" />
            Annuler{lastUndoLabel ? ` (${lastUndoLabel})` : ''}
          </button>

          <button
            type="button"
            onClick={() => setShowSetupModal(true)}
            className="flex h-8 items-center gap-1 border border-purple-400/50 bg-purple-500/20 px-2.5 text-[11px] font-black text-purple-100 hover:bg-purple-500/30"
          >
            <Settings2 className="h-3.5 w-3.5 text-purple-300" />
            Six & Postes
          </button>

          {onOpenGamePlan && (
            <button
              type="button"
              onClick={onOpenGamePlan}
              className="flex h-8 items-center gap-1 border border-emerald-400/60 bg-emerald-500/20 px-2.5 text-[11px] font-black text-emerald-100 hover:bg-emerald-500/30"
            >
              <Crosshair className="h-3.5 w-3.5 text-emerald-300" />
              Plan de jeu
            </button>
          )}

          {onSwitchClassicMode && (
            <button
              type="button"
              onClick={onSwitchClassicMode}
              className="h-8 border border-slate-700 bg-slate-950 px-2 text-[10px] font-bold text-slate-400 hover:text-slate-200"
              title="Basculer sur la saisie par liste classique"
            >
              Mode liste
            </button>
          )}
        </div>
      </div>

      {/* BANDEAU DE GUIDAGE CONTEXTUEL + OPTION SURCHARGE DÉPART ATTAQUE + TENDANCE SERVEUR ADVERSE */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950 px-3 py-1 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`inline-block h-2 w-2 shrink-0 ${
              isPreServe ? 'bg-sky-400' : 'bg-amber-400'
            }`}
          />
          <strong className="truncate font-bold text-slate-200">{guidanceText}</strong>
        </div>

        {/* Surcharge facultative en 1 clic du couloir d'attaque (ex: croix, slide ou P1 en 4/2) */}
        {!isPreServe && selectedAttacker && (
          <div className="flex items-center gap-1">
            <span className="text-[10px] font-bold uppercase text-slate-400">Départ :</span>
            {ATTACK_SLOTS_BAR.map((slot) => {
              const active = (attackSlotOverride || selectedAttacker.attackSlot) === slot.key;
              return (
                <button
                  key={slot.key}
                  type="button"
                  onClick={() => setAttackSlotOverride(slot.key)}
                  className={`border px-2 py-0.5 text-[10px] font-black ${
                    active
                      ? 'border-amber-300 bg-amber-400 text-slate-950'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {slot.label}
                </button>
              );
            })}
          </div>
        )}

        {opponentServerHint && (
          <span className="border border-sky-500/40 bg-sky-950/60 px-2 py-0.5 text-[10px] font-black text-sky-200">
            {opponentServerHint}
          </span>
        )}
      </div>

      {/* ZONE CENTRALE 3 COLONNES : ÉQUIPE GAUCHE | TERRAIN HORIZONTAL | ÉQUIPE DROITE */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {renderTeamWing(leftTeamKey)}

        <div className="min-h-0 min-w-0 flex-1">
          <ClickAndScoutCourt
            viewModel={viewModel}
            homeName={homeName}
            awayName={awayName}
            courtFlipped={cs.courtFlipped}
            selectedAttacker={selectedAttacker}
            attackOriginOverride={activeAttackOrigin?.point || null}
            pendingServe={pendingServe}
            pendingAttack={pendingAttack}
            lastTrajectory={lastTrajectory}
            onCourtPointTap={handleCourtPointTap}
            onPlayerTokenTap={handlePlayerTokenTap}
            onChooseReceptionEval={handleChooseReceptionEval}
            onChooseAttackEval={handleChooseAttackEval}
            onQuickUntouchedAce={handleQuickUntouchedAce}
            onCancelPending={() => {
              setPendingServe(null);
              setPendingAttack(null);
              setSelectedAttacker(null);
            }}
          />
        </div>

        {renderTeamWing(rightTeamKey)}
      </div>

      {/* PIED DE PAGE ULTRA-COMPACT : DERNIÈRES ACTIONS SAISIES */}
      <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-t border-slate-800 bg-slate-900/95 px-2.5 py-1">
        <span className="shrink-0 text-[10px] font-black uppercase tracking-wider text-slate-500">
          Historique :
        </span>
        {recentActions.length === 0 ? (
          <span className="text-[11px] font-semibold text-slate-500">
            Prêt — touchez le terrain ou un réceptionneur pour démarrer le match.
          </span>
        ) : (
          recentActions.map((act) => (
            <span
              key={act.id}
              className="inline-flex shrink-0 items-center gap-1.5 border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[11px]"
            >
              <strong
                className={`px-1 text-[9px] font-black ${
                  act.side === 'away'
                    ? 'bg-sky-600 text-white'
                    : 'bg-amber-400 text-slate-950'
                }`}
              >
                {act.side === 'away' ? 'ADV' : 'NOUS'}
              </strong>
              <span className="font-bold text-slate-200">
                {act.num ? `#${act.num}` : 'Éq.'}
              </span>
              <strong className="text-amber-300">{act.r}</strong>
              {(act.start_zone || act.end_zone) && (
                <span className="text-[10px] text-slate-400">
                  {act.start_zone || '?'}→{act.end_zone || '?'}
                </span>
              )}
            </span>
          ))
        )}
      </div>

      {/* MODALE DE CHANGEMENT RAPIDE */}
      {subModalTeam && (
        <SubstitutionModal
          teamKey={subModalTeam}
          teamName={subModalTeam === 'home' ? homeName : awayName}
          roster={subModalTeam === 'home' ? readyState.players : readyState.opp}
          onCourtTokens={subModalTeam === 'home' ? homeTokens : awayTokens}
          lineup={subModalTeam === 'home' ? cs.homeLineup : cs.awayLineup}
          onClose={() => setSubModalTeam(null)}
          onConfirmSub={({ outNum, inNum, inRole, inName }) => {
            commit(
              applyTeamSubstitution(readyState, {
                teamKey: subModalTeam,
                outNum,
                inNum,
                inRole,
                inName,
              })
            );
            setSubModalTeam(null);
          }}
        />
      )}

      {/* MODALE SIX DE DÉPART, POSTES & PLACEMENT 5-1 MONDIAL */}
      {showSetupModal && (
        <LineupAndRolesSetupModal
          state={readyState}
          onClose={() => setShowSetupModal(false)}
          onSave={(payload) => {
            commit(applyMatchLineupSetup(readyState, payload));
            setShowSetupModal(false);
          }}
        />
      )}
    </div>
  );
}

/** Modale tactile rapide de Changement joueur (Titulaire <-> Banc ou Nouveau N°). */
function SubstitutionModal({
  teamKey,
  teamName,
  roster = [],
  onCourtTokens = [],
  lineup = {},
  onClose,
  onConfirmSub,
}) {
  const regularCourtNums = COURT_POSITIONS.map((pos) => Number(lineup[pos])).filter(Boolean);
  const [outNum, setOutNum] = useState(regularCourtNums[0] || null);
  const [customNum, setCustomNum] = useState('');
  const [customName, setCustomName] = useState('');
  const [customRole, setCustomRole] = useState('');

  const onCourtSet = new Set(regularCourtNums);
  const benchPlayers = roster.filter(
    (p) =>
      playerNum(p) > 0 &&
      !onCourtSet.has(playerNum(p)) &&
      String(p.role || '').toLowerCase() !== 'libero'
  );

  const selectedOutPlayer = roster.find((p) => playerNum(p) === Number(outNum));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col border-2 border-amber-400 bg-slate-900 p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2">
          <div>
            <h3 className="text-sm font-black uppercase text-white">
              Changement · {teamName}
            </h3>
            <p className="text-[11px] font-semibold text-slate-400">
              1. Choisissez le joueur sortant · 2. Touchez le joueur entrant
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-slate-700 bg-slate-950 p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto pr-1">
          <div className="mb-2 text-[11px] font-black uppercase text-amber-300">
            1. Joueur qui sort (6 sur le terrain)
          </div>
          <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {COURT_POSITIONS.map((pos) => {
              const num = Number(lineup[pos]);
              if (!num) return null;
              const p = roster.find((x) => playerNum(x) === num);
              const active = Number(outNum) === num;
              return (
                <button
                  key={pos}
                  type="button"
                  onClick={() => {
                    setOutNum(num);
                    setCustomRole(p?.role || 'universal');
                  }}
                  className={`flex flex-col items-center border p-2 transition ${
                    active
                      ? 'border-amber-200 bg-amber-400 text-slate-950'
                      : 'border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <span className="text-[9px] font-bold opacity-75">{pos}</span>
                  <strong className="font-mono text-lg font-black">#{num}</strong>
                  <span className="max-w-full truncate text-[9px] font-bold">
                    {p?.first || p?.role || ''}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mb-2 text-[11px] font-black uppercase text-emerald-300">
            2. Joueur qui entre (Banc)
          </div>
          {benchPlayers.length > 0 ? (
            <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {benchPlayers.map((p) => {
                const num = playerNum(p);
                return (
                  <button
                    key={p.id || num}
                    type="button"
                    disabled={!outNum}
                    onClick={() =>
                      onConfirmSub({
                        outNum,
                        inNum: num,
                        inRole:
                          p.role && p.role !== 'universal'
                            ? p.role
                            : selectedOutPlayer?.role || 'universal',
                      })
                    }
                    className="flex flex-col items-center border border-emerald-500/40 bg-emerald-950/30 p-2 text-emerald-100 hover:bg-emerald-500/30 active:scale-95 disabled:opacity-40"
                  >
                    <strong className="font-mono text-lg font-black">#{num}</strong>
                    <span className="max-w-full truncate text-[10px] font-bold">
                      {p.first || 'Entrant'}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="mb-3 text-xs text-slate-400">
              Aucun remplaçant enregistré sur le banc — saisissez son numéro ci-dessous.
            </p>
          )}

          {/* Ajout éclair d'un nouveau numéro non listé (très fréquent pour l'adversaire) */}
          <div className="border border-slate-800 bg-slate-950 p-2.5">
            <div className="mb-1.5 text-[10px] font-black uppercase text-slate-400">
              Ou faire entrer un nouveau numéro à la volée
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="99"
                placeholder="N°"
                value={customNum}
                onChange={(e) => setCustomNum(e.target.value)}
                className="h-9 w-20 border border-slate-700 bg-slate-900 px-2 font-mono text-sm font-black text-white"
              />
              <input
                type="text"
                placeholder="Nom (opt.)"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                className="h-9 flex-1 border border-slate-700 bg-slate-900 px-2 text-xs font-bold text-white"
              />
              <select
                value={customRole || selectedOutPlayer?.role || 'universal'}
                onChange={(e) => setCustomRole(e.target.value)}
                className="h-9 border border-slate-700 bg-slate-900 px-2 text-xs font-bold text-white"
              >
                {ROLE_OPTIONS.filter((r) => r.value !== 'libero').map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!outNum || !Number(customNum)}
                onClick={() =>
                  onConfirmSub({
                    outNum,
                    inNum: Number(customNum),
                    inRole: customRole || selectedOutPlayer?.role || 'universal',
                    inName: customName,
                  })
                }
                className="flex h-9 items-center gap-1 border border-emerald-300 bg-emerald-500 px-3 text-xs font-black text-slate-950 disabled:opacity-40"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Valider
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Modale complète « Six & Postes » pour renseigner les postes des joueurs,
 * générer automatiquement le 6 de départ 5-1 mondial selon la rotation P1..P6,
 * et configurer le libéro automatique des deux équipes.
 */
function LineupAndRolesSetupModal({ state, onClose, onSave }) {
  const cs = state.clickScout;
  const [activeTab, setActiveTab] = useState('home');
  const [homeName, setHomeName] = useState(state.match.us || 'Notre équipe');
  const [awayName, setAwayName] = useState(state.match.opp || 'Adversaire');
  const [homeRoster, setHomeRoster] = useState(() =>
    JSON.parse(JSON.stringify(state.players || []))
  );
  const [awayRoster, setAwayRoster] = useState(() =>
    JSON.parse(JSON.stringify(state.opp || []))
  );
  const [homeLineup, setHomeLineup] = useState(() => ({ ...cs.homeLineup }));
  const [awayLineup, setAwayLineup] = useState(() => ({ ...cs.awayLineup }));
  const [homeLibero, setHomeLibero] = useState(cs.homeLibero || '');
  const [awayLibero, setAwayLibero] = useState(cs.awayLibero || '');
  const [liberoAutoHome, setLiberoAutoHome] = useState(cs.liberoAuto?.home !== false);
  const [liberoAutoAway, setLiberoAutoAway] = useState(cs.liberoAuto?.away !== false);
  const [servingTeam, setServingTeamLocal] = useState(cs.servingTeam || 'home');
  const [targetRot, setTargetRot] = useState(
    activeTab === 'home' ? cs.homeSetterPos || 'P1' : cs.awaySetterPos || 'P1'
  );
  const [newNum, setNewNum] = useState('');
  const [newFirst, setNewFirst] = useState('');
  const [newRole, setNewRole] = useState('outside');

  const isHome = activeTab === 'home';
  const roster = isHome ? homeRoster : awayRoster;
  const setRoster = isHome ? setHomeRoster : setAwayRoster;
  const lineup = isHome ? homeLineup : awayLineup;
  const setLineup = isHome ? setHomeLineup : setAwayLineup;
  const liberoVal = isHome ? homeLibero : awayLibero;
  const setLiberoVal = isHome ? setHomeLibero : setAwayLibero;

  const handleAutoPlace51 = (rotCode) => {
    const rot = rotCode || targetRot || 'P1';
    setTargetRot(rot);
    const byRole = (r) =>
      roster.filter((p) => p.role === r && playerNum(p) > 0).map(playerNum);
    const setter = byRole('setter')[0] || null;
    const opposite = byRole('opposite')[0] || null;
    const outsides = byRole('outside');
    const middles = byRole('middle');
    const built = buildStandard51Lineup({
      setter,
      opposite,
      outsides,
      middles,
      setterPos: rot,
    });
    setLineup(built);
    const lib = byRole('libero')[0];
    if (lib && !liberoVal) setLiberoVal(lib);
  };

  const handleAddPlayer = () => {
    const n = Number(newNum);
    if (!n) return;
    if (roster.some((p) => playerNum(p) === n)) return;
    const entry = {
      id: `${isHome ? 'us' : 'opp'}_${Date.now().toString(36)}`,
      num: n,
      first: newFirst.trim() || (isHome ? 'Joueur' : 'Adv'),
      name: '',
      role: newRole,
      starter: false,
    };
    setRoster([...roster, entry]);
    if (newRole === 'libero' && !liberoVal) setLiberoVal(n);
    setNewNum('');
    setNewFirst('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-3 backdrop-blur-sm">
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col border-2 border-purple-400 bg-slate-900 p-4 shadow-2xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
          <div>
            <h3 className="text-base font-black uppercase text-white">
              Six de départ, Postes & Placement Mondial P1–P6
            </h3>
            <p className="text-xs font-semibold text-slate-400">
              Attribuez les postes (Passeur, Pointu, 2 R4, 2 Centraux, Libéro) : le moteur place automatiquement les joueurs sur le terrain.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-slate-700 bg-slate-950 p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sélecteur Équipe + Premier serveur */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('home');
                setTargetRot(cs.homeSetterPos || 'P1');
              }}
              className={`h-9 border px-4 text-xs font-black uppercase ${
                isHome
                  ? 'border-amber-300 bg-amber-400 text-slate-950'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              Notre équipe ({homeName})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('away');
                setTargetRot(cs.awaySetterPos || 'P1');
              }}
              className={`h-9 border px-4 text-xs font-black uppercase ${
                !isHome
                  ? 'border-sky-300 bg-sky-400 text-slate-950'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              Adversaire ({awayName})
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-400">Au service :</span>
            <button
              type="button"
              onClick={() => setServingTeamLocal('home')}
              className={`h-8 border px-2.5 text-[11px] font-black ${
                servingTeam === 'home'
                  ? 'border-amber-300 bg-amber-400 text-slate-950'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              {homeName}
            </button>
            <button
              type="button"
              onClick={() => setServingTeamLocal('away')}
              className={`h-8 border px-2.5 text-[11px] font-black ${
                servingTeam === 'away'
                  ? 'border-sky-300 bg-sky-400 text-slate-950'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              {awayName}
            </button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto pr-1 lg:grid-cols-[1.15fr_1fr]">
          {/* Colonne gauche : Effectif & Postes */}
          <div className="flex flex-col gap-2 border border-slate-800 bg-slate-950 p-3">
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-black uppercase text-slate-400">
                Nom équipe :
              </label>
              <input
                type="text"
                value={isHome ? homeName : awayName}
                onChange={(e) =>
                  isHome ? setHomeName(e.target.value) : setAwayName(e.target.value)
                }
                className="h-8 flex-1 border border-slate-700 bg-slate-900 px-2 text-xs font-black text-white"
              />
            </div>

            <div className="max-h-[290px] overflow-y-auto border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-900 text-[10px] font-black uppercase text-slate-400">
                  <tr>
                    <th className="p-1.5">N°</th>
                    <th className="p-1.5">Nom</th>
                    <th className="p-1.5">Poste</th>
                    <th className="p-1.5"></th>
                  </tr>
                </thead>
                <tbody>
                  {roster.map((p, idx) => (
                    <tr key={p.id || idx} className="border-t border-slate-800/80">
                      <td className="p-1">
                        <input
                          type="number"
                          value={p.num}
                          onChange={(e) => {
                            const next = [...roster];
                            next[idx] = { ...p, num: Number(e.target.value) || '' };
                            setRoster(next);
                          }}
                          className="h-7 w-14 border border-slate-700 bg-slate-900 px-1.5 font-mono text-xs font-black text-white"
                        />
                      </td>
                      <td className="p-1">
                        <input
                          type="text"
                          value={p.first || ''}
                          onChange={(e) => {
                            const next = [...roster];
                            next[idx] = { ...p, first: e.target.value };
                            setRoster(next);
                          }}
                          className="h-7 w-full border border-slate-700 bg-slate-900 px-1.5 text-xs font-bold text-white"
                        />
                      </td>
                      <td className="p-1">
                        <select
                          value={p.role || 'universal'}
                          onChange={(e) => {
                            const role = e.target.value;
                            const next = [...roster];
                            next[idx] = { ...p, role };
                            setRoster(next);
                            if (role === 'libero' && playerNum(p)) {
                              setLiberoVal(playerNum(p));
                            }
                          }}
                          className="h-7 w-full border border-slate-700 bg-slate-900 px-1 text-[11px] font-bold text-white"
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-1 text-right">
                        <button
                          type="button"
                          onClick={() => setRoster(roster.filter((_, i) => i !== idx))}
                          className="px-1.5 text-xs font-black text-rose-400 hover:text-rose-200"
                          title="Retirer"
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Ajout joueur rapide */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <input
                type="number"
                placeholder="N°"
                value={newNum}
                onChange={(e) => setNewNum(e.target.value)}
                className="h-8 w-16 border border-slate-700 bg-slate-900 px-2 font-mono text-xs font-black text-white"
              />
              <input
                type="text"
                placeholder="Prénom / Nom"
                value={newFirst}
                onChange={(e) => setNewFirst(e.target.value)}
                className="h-8 flex-1 border border-slate-700 bg-slate-900 px-2 text-xs font-bold text-white"
              />
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                className="h-8 border border-slate-700 bg-slate-900 px-2 text-xs font-bold text-white"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddPlayer}
                className="h-8 border border-emerald-400 bg-emerald-500 px-3 text-xs font-black text-slate-950"
              >
                + Ajouter
              </button>
            </div>
          </div>

          {/* Colonne droite : Générateur 5-1 automatique + Grille P1..P6 + Libéro */}
          <div className="flex flex-col gap-3 border border-slate-800 bg-slate-950 p-3">
            <div className="border border-emerald-500/40 bg-emerald-950/20 p-2.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-black uppercase text-emerald-300">
                <Sparkles className="h-4 w-4" />
                Placement 5-1 mondial automatique
              </div>
              <p className="mb-2 text-[11px] text-slate-300">
                Touchez la rotation de départ du passeur pour remplir automatiquement les 6 postes en croix :
              </p>
              <div className="grid grid-cols-6 gap-1">
                {ROTATION_CYCLE.map((rot) => (
                  <button
                    key={rot}
                    type="button"
                    onClick={() => handleAutoPlace51(rot)}
                    className={`h-9 border font-mono text-xs font-black ${
                      targetRot === rot
                        ? 'border-emerald-200 bg-emerald-400 text-slate-950'
                        : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    {rot}
                  </button>
                ))}
              </div>
            </div>

            {/* Grille terrain des 6 postes officiels : Avant (P4, P3, P2) / Arrière (P5, P6, P1) */}
            <div>
              <div className="mb-1 text-center text-[10px] font-black uppercase tracking-widest text-amber-300">
                ▲ FILET ▲
              </div>
              <div className="grid grid-cols-3 gap-2 border border-slate-700 bg-slate-900 p-2.5">
                {['P4', 'P3', 'P2', 'P5', 'P6', 'P1'].map((pos) => (
                  <label key={pos} className="flex flex-col gap-1 border border-slate-800 bg-slate-950 p-2">
                    <span className="font-mono text-[10px] font-black text-amber-300">
                      {pos} {pos === 'P1' ? '(Serv.)' : ''}
                    </span>
                    <select
                      value={lineup[pos] || ''}
                      onChange={(e) => {
                        const val = Number(e.target.value) || null;
                        setLineup({ ...lineup, [pos]: val });
                      }}
                      className="h-8 border border-slate-700 bg-slate-900 px-1 font-mono text-xs font-black text-white"
                    >
                      <option value="">—</option>
                      {roster
                        .filter((p) => p.role !== 'libero' && playerNum(p) > 0)
                        .map((p) => (
                          <option key={p.id || p.num} value={playerNum(p)}>
                            #{playerNum(p)} {p.first || ''} ({ROLE_OPTIONS.find((r) => r.value === p.role)?.label.split(' ')[0] || 'J'})
                          </option>
                        ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>

            {/* Libéro automatique */}
            <div className="flex flex-wrap items-center justify-between gap-2 border border-rose-500/30 bg-rose-950/20 p-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase text-rose-200">Libéro :</span>
                <select
                  value={liberoVal || ''}
                  onChange={(e) => setLiberoVal(Number(e.target.value) || '')}
                  className="h-8 border border-slate-700 bg-slate-900 px-2 font-mono text-xs font-black text-white"
                >
                  <option value="">— Aucun libéro —</option>
                  {roster
                    .filter((p) => playerNum(p) > 0)
                    .map((p) => (
                      <option key={p.id || p.num} value={playerNum(p)}>
                        #{playerNum(p)} {p.first || ''}
                      </option>
                    ))}
                </select>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-rose-100">
                <input
                  type="checkbox"
                  checked={isHome ? liberoAutoHome : liberoAutoAway}
                  onChange={(e) =>
                    isHome
                      ? setLiberoAutoHome(e.target.checked)
                      : setLiberoAutoAway(e.target.checked)
                  }
                />
                Remplace auto. les centraux arrière
              </label>
            </div>
          </div>
        </div>

        <div className="mt-3 flex justify-end gap-2 border-t border-slate-800 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="h-10 border border-slate-700 bg-slate-950 px-4 text-xs font-black uppercase text-slate-300"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() =>
              onSave({
                homeName,
                awayName,
                homeRoster,
                awayRoster,
                homeLineup,
                awayLineup,
                homeLibero,
                awayLibero,
                liberoAutoHome,
                liberoAutoAway,
                servingTeam,
              })
            }
            className="flex h-10 items-center gap-1.5 border border-amber-200 bg-amber-400 px-5 text-xs font-black uppercase text-slate-950 hover:bg-amber-300"
          >
            <Zap className="h-4 w-4" />
            Appliquer sur le terrain
          </button>
        </div>
      </div>
    </div>
  );
}
