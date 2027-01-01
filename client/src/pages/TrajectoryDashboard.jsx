import PancakeLogo from '../components/PancakeLogo';
// ============================================================================
// Fiche de trajectoire d'un match (mode Annotation — notations DataVolley).
//   • Attaque : # (vert), + (bleu), 0 (orange), = (rouge si dehors ou filet) ;
//     Frappée = flèche droite · Feinte = flèche en arc de cercle ;
//     si le 2e point touche la zone de bloc (affichée en transparence au survol),
//     un 3e point est tracé : OUT → # (vert) automatique, dans le terrain adverse →
//     choix entre #, +, 0 ou /, dans le camp de l'attaquant → choix entre +, 0 ou /.
//   • Service : # (vert), + (bleu), ! (bleu), 0 (bleu), - (bleu),
//     = (rouge si dehors ou filet).
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import TrajectoryCourt from '../components/TrajectoryCourt';
import ShortcutSettings from '../components/ShortcutSettings';
import useKindShortcut from '../hooks/useKindShortcut';
import { teamsAPI, trajectoryAPI } from '../services/api';
import {
  ATTACK_TYPES,
  DEFAULT_ATTACK_TYPE,
  DEFAULT_SERVE_TYPE,
  FAULT_RESULT,
  SERVE_TYPES,
  TRAJECTORY_KINDS,
  WIN_RESULT,
  attackTypeLabel,
  blockReboundOutcome,
  countByResult,
  formatEffPct,
  netCordReboundOutcome,
  normalizeResultForKind,
  popupResultsFor,
  regroupShotsToStart,
  removeSelectedShots,
  resultColor,
  resultLabel,
  resultMeta,
  resultsForKind,
  rosterOf,
  serveTypeLabel,
  shotFromRow,
  shotToRow,
  teamReport,
  updateSelectedShotsAttackType,
  updateSelectedShotsServeType,
} from '../utils/trajectory';
import { formatKeyLabel } from '../utils/shortcuts';
import { ArrowDownUp, Check, Eye, House, Keyboard, Pencil, Plane, Save, Trash, Users, X } from '../components/icons';

const TEAM_TABS = [
  { side: 'home', label: 'Équipe 1', icon: House },
  { side: 'away', label: 'Équipe 2', icon: Plane },
];

/** Libellé d'un type de frappe : « Services » / « Attaque ». */
const kindLabelOf = (k) => TRAJECTORY_KINDS.find((x) => x.id === k)?.label || k;

export default function TrajectoryDashboard() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [match, setMatch] = useState(null);
  const [shots, setShots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [side, setSide] = useState('home');
  const [kind, setKind] = useState('serve');
  const [serveType, setServeType] = useState(DEFAULT_SERVE_TYPE);
  const [attackType, setAttackType] = useState(DEFAULT_ATTACK_TYPE);
  const [pending, setPending] = useState(null); // flèche en attente de notation DataVolley
  const [blockOutPending, setBlockOutPending] = useState(null); // 3e point après touche au bloc
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(null);
  const [renaming, setRenaming] = useState(false);
  const [editName, setEditName] = useState('');
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [gridDensity, setGridDensity] = useState('standard'); // 'compact' | 'standard' | 'large'
  const [flipped, setFlipped] = useState(false); // rotation 180° des terrains au changement de côté
  const [onlyActivePlayers, setOnlyActivePlayers] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const loadedRef = useRef(false);
  const dirtyRef = useRef(false);
  const saveTimer = useRef(null);
  const flashTimer = useRef(null);

  useEffect(() => { loadedRef.current = false; }, [id]);
  useEffect(() => { setBlockOutPending(null); setPending(null); }, [side, kind]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await trajectoryAPI.getOne(id);
      setMatch(res.data.match);
      setShots(
        (res.data.shots || [])
          .map(shotFromRow)
          .map((shot) => ({ ...shot, result: normalizeResultForKind(shot.result, shot.kind) }))
      );
      setError(null);
    } catch (err) {
      setError(err.response?.data?.error || 'Fiche de trajectoire introuvable.');
    } finally {
      setLoading(false);
      loadedRef.current = true;
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const notify = useCallback((ok, text) => {
    setFlash({ ok, text });
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 3200);
  }, []);

  // Enregistrement automatique des flèches (un seul appel pour plusieurs tracés).
  useEffect(() => {
    if (!loadedRef.current || !dirtyRef.current) return undefined;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaving(true);
    saveTimer.current = setTimeout(async () => {
      try {
        await trajectoryAPI.saveShots(id, shots.map(shotToRow));
        dirtyRef.current = false;
        setSaving(false);
      } catch (err) {
        setSaving(false);
        notify(false, err.response?.data?.error || 'Échec de l’enregistrement.');
      }
    }, 600);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [shots, id, notify]);

  useEffect(() => {
    teamsAPI.getAll().catch(() => {});
  }, []);

  const addShot = useCallback((shot) => {
    dirtyRef.current = true;
    setShots((prev) => [...prev, shot]);
  }, []);

  const removeLastForPlayer = (teamSide, shotKind, number) => {
    dirtyRef.current = true;
    setShots((prev) => {
      for (let i = prev.length - 1; i >= 0; i -= 1) {
        const s = prev[i];
        if (s.team_side === teamSide && s.kind === shotKind && Number(s.player_number) === Number(number)) {
          return [...prev.slice(0, i), ...prev.slice(i + 1)];
        }
      }
      return prev;
    });
  };

  const clearKind = () => {
    if (!window.confirm(`Effacer toutes les flèches « ${TRAJECTORY_KINDS.find((k) => k.id === kind)?.label} » de cette équipe ?`)) return;
    dirtyRef.current = true;
    setShots((prev) => prev.filter((s) => !(s.team_side === side && s.kind === kind)));
  };

  // --- Données dérivées -----------------------------------------------------
  const homeTeam = match?.home_team || null;
  const awayTeam = match?.away_team || null;
  const hasAway = !!(awayTeam || match?.away_team_id);
  const teamOf = (s) => (s === 'home' ? homeTeam : awayTeam);
  const teamNameOf = (s) =>
    teamOf(s)?.name || (s === 'home' ? match?.team1_name : match?.team2_name) || (s === 'home' ? 'Équipe 1' : 'Équipe 2');
  const currentName = teamNameOf(side);
  const opponentName = hasAway ? teamNameOf(side === 'home' ? 'away' : 'home') : '';
  const roster = useMemo(() => rosterOf(teamOf(side)), [homeTeam, awayTeam, side]);
  const sideShots = useMemo(() => shots.filter((s) => s.team_side === side && s.kind === kind), [shots, side, kind]);
  const visibleRoster = useMemo(() => {
    if (!onlyActivePlayers) return roster;
    const withShots = new Set(sideShots.map((s) => Number(s.player_number)));
    return roster.filter((p) => withShots.has(Number(p.number)));
  }, [roster, sideShots, onlyActivePlayers]);
  const recap = useMemo(() => countByResult(sideShots), [sideShots]);
  const summary = useMemo(() => teamReport(sideShots, roster), [sideShots, roster]);
  const legendResults = useMemo(() => resultsForKind(kind), [kind]);
  const kindLabel = kindLabelOf(kind);

  // --- Interactions ---------------------------------------------------------
  const handleComplete = useCallback(
    (player, from, to, outcome) => {
      const base = {
        team_side: side,
        player_number: player.number,
        kind,
        start: from,
        via: null,
        end: to,
        serve_type: kind === 'serve' ? serveType : null,
        attack_type: kind === 'attack' ? attackType : null,
        set_number: null,
      };

      // Compatibilité si outcome est une chaîne simple
      if (typeof outcome === 'string') {
        addShot({ ...base, result: normalizeResultForKind(outcome, kind) });
        return;
      }

      if (outcome?.type === 'auto') {
        const resCode = outcome.result || FAULT_RESULT;
        addShot({ ...base, result: resCode });
        const reasonText = outcome.reason === 'net' ? 'Dans le filet' : 'Hors des lignes';
        const feintText = kind === 'attack' && attackType === 'feinte' ? ' · Feinte' : '';
        notify(true, `${reasonText} (${resCode}${feintText}) — n°${player.number} : flèche rouge enregistrée.`);
        return;
      }

      if (outcome?.type === 'block') {
        setBlockOutPending({ ...base, attack_type: DEFAULT_ATTACK_TYPE, via: to, end: null, player });
        notify(true, `Touche au bloc (n°${player.number}) : tracez le 3e point (OUT → # vert, terrain adverse → #, +, 0 ou /, camp → +, 0 ou /).`);
        return;
      }

      if (outcome?.type === 'net_cord') {
        setBlockOutPending({ ...base, via: to, end: null, player });
        notify(true, `Balle câblée au filet (n°${player.number}) : placez le 3e point de chute de l’autre côté puis choisissez la notation.`);
        return;
      }

      setPending({ ...base, player, afterBlock: false, inOpponentCourt: false, afterNetCord: false });
    },
    [side, kind, serveType, attackType, addShot, notify]
  );

  const handleCompleteBlockTouch = useCallback(
    (endPoint) => {
      if (!blockOutPending || !endPoint) return;

      // Cas 1 : Service en balle câblée (a touché le filet puis passe de l'autre côté)
      if (blockOutPending.kind === 'serve') {
        const cordRebound = netCordReboundOutcome(endPoint, blockOutPending.start);
        if (cordRebound?.type === 'auto') {
          const resCode = cordRebound.result || FAULT_RESULT;
          const reasonText = cordRebound.reason === 'net' ? 'Balle câblée non passée' : 'Balle câblée hors des lignes';
          addShot({
            team_side: blockOutPending.team_side,
            player_number: blockOutPending.player_number,
            kind: 'serve',
            start: blockOutPending.start,
            via: blockOutPending.via,
            end: endPoint,
            result: resCode,
            serve_type: blockOutPending.serve_type || serveType,
            set_number: blockOutPending.set_number ?? null,
          });
          notify(true, `${reasonText} (${resCode}) — n°${blockOutPending.player_number} : flèche rouge enregistrée.`);
          setBlockOutPending(null);
          return;
        }

        // 3e point dans le terrain adverse → ouverture de la popup de notation Service (#, +, !, 0, -, =)
        setPending({
          ...blockOutPending,
          end: endPoint,
          afterBlock: false,
          afterNetCord: true,
        });
        setBlockOutPending(null);
        return;
      }

      // Cas 2 : Attaque avec touche au bloc
      const rebound = blockReboundOutcome(endPoint, blockOutPending.start);
      if (rebound?.type === 'auto') {
        const resCode = rebound.result || WIN_RESULT;
        addShot({
          team_side: blockOutPending.team_side,
          player_number: blockOutPending.player_number,
          kind: 'attack',
          start: blockOutPending.start,
          via: blockOutPending.via,
          end: endPoint,
          result: resCode,
          serve_type: null,
          attack_type: DEFAULT_ATTACK_TYPE,
          set_number: blockOutPending.set_number ?? null,
        });
        notify(true, `Bloc-out (${resCode}) — n°${blockOutPending.player_number} : flèche verte enregistrée.`);
        setBlockOutPending(null);
        return;
      }

      // 3e point dans le terrain : terrain adverse → #, +, 0 ou / ; camp attaquant → +, 0 ou /
      setPending({
        ...blockOutPending,
        attack_type: DEFAULT_ATTACK_TYPE,
        end: endPoint,
        afterBlock: true,
        inOpponentCourt: Boolean(rebound?.inOpponentCourt),
        afterNetCord: false,
      });
      setBlockOutPending(null);
    },
    [blockOutPending, serveType, addShot, notify]
  );

  const handleRegroup = useCallback(
    (player, targetShots, newStart) => {
      if (!targetShots?.length || !newStart) return;
      dirtyRef.current = true;
      setShots((prev) => regroupShotsToStart(prev, targetShots, newStart));
      const n = targetShots.length;
      notify(
        true,
        `${n} flèche${n > 1 ? 's' : ''} regroupée${n > 1 ? 's' : ''} sur un même départ — n°${player.number} (${kindLabel}).`
      );
    },
    [kindLabel, notify]
  );

  const handleDeleteSelected = useCallback(
    (player, targetShots) => {
      if (!targetShots?.length) return;
      dirtyRef.current = true;
      setShots((prev) => removeSelectedShots(prev, targetShots));
      const n = targetShots.length;
      notify(
        true,
        `${n} flèche${n > 1 ? 's' : ''} supprimée${n > 1 ? 's' : ''} — n°${player.number} (${kindLabel}).`
      );
    },
    [kindLabel, notify]
  );

  const handleChangeServeType = useCallback(
    (player, targetShots, nextServeType) => {
      if (!targetShots?.length) return;
      dirtyRef.current = true;
      setShots((prev) => updateSelectedShotsServeType(prev, targetShots, nextServeType));
      const n = targetShots.length;
      notify(
        true,
        `${n} service${n > 1 ? 's' : ''} passé${n > 1 ? 's' : ''} en ${serveTypeLabel(nextServeType).toLowerCase()} — n°${player.number}.`
      );
    },
    [notify]
  );

  const handleChangeAttackType = useCallback(
    (player, targetShots, nextAttackType) => {
      if (!targetShots?.length) return;
      dirtyRef.current = true;
      setShots((prev) => updateSelectedShotsAttackType(prev, targetShots, nextAttackType));
      const n = targetShots.length;
      notify(
        true,
        `${n} attaque${n > 1 ? 's' : ''} passée${n > 1 ? 's' : ''} en ${attackTypeLabel(nextAttackType).toLowerCase()} — n°${player.number}.`
      );
    },
    [notify]
  );

  const chooseResult = useCallback(
    (result) => {
      if (!pending) return;
      const finalAttackType = pending.kind === 'attack'
        ? (pending.afterBlock ? DEFAULT_ATTACK_TYPE : (pending.attack_type || DEFAULT_ATTACK_TYPE))
        : null;
      addShot({
        team_side: pending.team_side,
        player_number: pending.player_number,
        kind: pending.kind,
        start: pending.start,
        via: pending.via || null,
        end: pending.end,
        result,
        serve_type: pending.kind === 'serve' ? (pending.serve_type || serveType) : null,
        attack_type: finalAttackType,
        set_number: pending.set_number ?? null,
      });
      const feintSuffix = finalAttackType === 'feinte' ? ' · Feinte' : '';
      notify(true, `Notation ${resultLabel(result, pending.kind)}${feintSuffix} — n°${pending.player_number} (${kindLabelOf(pending.kind)}).`);
      setPending(null);
    },
    [pending, serveType, addShot, notify]
  );

  const saveName = async () => {
    const name = editName.trim();
    if (!name) {
      setRenaming(false);
      return;
    }
    try {
      const res = await trajectoryAPI.rename(id, name);
      setMatch((prev) => ({ ...prev, ...res.data.match }));
      setRenaming(false);
    } catch (err) {
      notify(false, err.response?.data?.error || 'Renommage impossible.');
    }
  };

  const deleteMatch = async () => {
    if (!window.confirm('Supprimer définitivement cette fiche de trajectoire ? Elle sera retirée de tous les postes.')) return;
    try {
      await trajectoryAPI.delete(id);
      navigate('/dashboard');
    } catch (err) {
      notify(false, err.response?.data?.error || 'Suppression impossible.');
    }
  };

  // Échap ferme la popup, F bascule Frappée/Feinte à l'attaque, et les touches DataVolley (#, +, !, 0, -, /, =) sélectionnent directement la notation.
  useEffect(() => {
    if (!pending) return undefined;
    const allowed = popupResultsFor(pending.kind, Boolean(pending.afterBlock), Boolean(pending.inOpponentCourt));
    const onKey = (event) => {
      if (event.key === 'Escape') {
        setPending(null);
        return;
      }
      if (pending.kind === 'attack' && !pending.afterBlock && (event.key === 'f' || event.key === 'F')) {
        event.preventDefault();
        setPending((prev) =>
          prev ? { ...prev, attack_type: prev.attack_type === 'feinte' ? 'normal' : 'feinte' } : prev
        );
        return;
      }
      if (allowed.includes(event.key)) {
        event.preventDefault();
        chooseResult(event.key);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending, chooseResult]);

  // Raccourci configurable : une seule touche bascule Services ↔ Attaque.
  const toggleKind = useCallback(() => {
    const next = kind === 'serve' ? 'attack' : 'serve';
    setKind(next);
    setPending(null);
    setBlockOutPending(null);
    notify(true, `Onglet ${kindLabelOf(next)}.`);
  }, [kind, notify]);

  const { shortcuts, setShortcuts } = useKindShortcut({
    onToggle: toggleKind,
    blocked: !!pending || !!blockOutPending || renaming || showShortcuts,
  });

  // --- Rendu ----------------------------------------------------------------
  if (loading) {
    return (
      <div className="video-dashboard tj-page">
        <div className="app-loading">
          <div className="spinner"></div>
          <p className="loading-text">Chargement de la fiche…</p>
        </div>
      </div>
    );
  }

  if (error || !match) {
    return (
      <div className="video-dashboard tj-page">
        <div className="vd-workspace">
          <nav className="video-tabs dv-nav">
            <motion.button className="back-btn" onClick={() => navigate('/dashboard')} whileHover={{ x: -2 }} whileTap={{ scale: 0.98 }}>←</motion.button>
            <div className="dv-title"><strong>Fiche de trajectoire</strong></div>
          </nav>
          <div className="vd-main">
            <div className="dv-panel">
              <p className="tj-error">{error || 'Fiche introuvable.'}</p>
              <button className="btn btn-secondary" onClick={() => navigate('/dashboard')}>Retour à l’accueil</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const popupChoices = pending
    ? popupResultsFor(pending.kind, Boolean(pending.afterBlock), Boolean(pending.inOpponentCourt))
    : [];

  return (
    <div className="video-dashboard tj-page">
      <div className="vd-workspace">
        <nav className="video-tabs dv-nav">
          <motion.button className="back-btn" onClick={() => navigate('/trajectories')} whileHover={{ x: -2 }} whileTap={{ scale: 0.98 }} title="Retour aux fiches de trajectoires">←</motion.button>
          <div className="dv-title">
            {renaming ? (
              <form onSubmit={(event) => { event.preventDefault(); saveName(); }} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input className="tj-rename-input" value={editName} onChange={(event) => setEditName(event.target.value)} autoFocus />
                <button className="btn btn-primary btn-sm" type="submit" title="Valider"><Check size={13} /></button>
                <button className="btn btn-secondary btn-sm" type="button" onClick={() => setRenaming(false)} title="Annuler"><X size={13} /></button>
              </form>
            ) : (
              <>
                <PancakeLogo size={18} />
                <strong>{match.name}</strong>
                <span className="dv-teams">
                  <House size={12} /> {teamNameOf('home')}
                  {hasAway && <>&nbsp;·&nbsp; <Plane size={12} /> {teamNameOf('away')}</>}
                </span>
              </>
            )}
          </div>
          <div className="video-tabs-group">
            {TEAM_TABS.filter((t) => t.side === 'home' || hasAway).map((t) => {
              const TeamIcon = t.icon;
              return (
                <button
                  key={t.side}
                  className={`video-tab ${side === t.side ? 'active' : ''}`}
                  onClick={() => { setSide(t.side); setPending(null); }}
                  title={teamNameOf(t.side)}
                >
                  <TeamIcon size={13} /> {t.label} · {teamNameOf(t.side)}
                </button>
              );
            })}
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => { setEditName(match.name || ''); setRenaming(true); }}
            title="Renommer la fiche"
          >
            <Pencil size={14} />
          </button>
          <button className="btn btn-secondary btn-sm" onClick={() => navigate('/teams')} title="Modifier les équipes et leurs joueurs">
            <Users size={14} /> Équipes
          </button>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => navigate(`/trajectories/${id}/consult`)}
            title="Ouvrir la fiche en consultation (filtres par notations et HeatMap)"
          >
            <Eye size={14} /> Consulter
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setShowShortcuts(true)}
            title="Choisir la touche qui bascule Services ↔ Attaque"
          >
            <Keyboard size={14} /> Raccourcis
          </button>
          <button
            className="btn btn-danger btn-sm"
            onClick={deleteMatch}
            title="Supprimer cette fiche (partagée entre tous les comptes)"
          >
            <Trash size={14} />
          </button>
          <div className="dv-save-state">
            {saving ? (<><Save size={12} /> Enregistrement…</>) : (<><Check size={12} /> Enregistré</>)}
          </div>
        </nav>

        <div className="vd-main">
          <motion.div className="dv-panel tj-panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
            <div className={`tj-toolbar tj-kind-${kind}`}>
              <div className="dv-stat-tabs">
                {TRAJECTORY_KINDS.map((k) => (
                  <button
                    key={k.id}
                    className={`video-tab ${kind === k.id ? 'active' : ''}`}
                    onClick={() => { setKind(k.id); setPending(null); }}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
              <span
                className="tj-toolbar-key"
                title="Touche qui bascule Services ↔ Attaque (modifiable via « Raccourcis »)"
              >
                <Keyboard size={12} /> {formatKeyLabel(shortcuts.toggleKind)}
              </span>
              <span className="tj-toolbar-team">
                {currentName}
                {opponentName ? ` vs ${opponentName}` : ''}
              </span>
              {kind === 'serve' && (
                <div className="dv-stat-tabs" title="Type de service par défaut (Smashé = trait plein, Flottant = pointillés)">
                  {SERVE_TYPES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      className={`video-tab ${serveType === st.id ? 'active' : ''}`}
                      onClick={() => setServeType(st.id)}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              )}
              {kind === 'attack' && (
                <div className="dv-stat-tabs" title="Type d'attaque par défaut (Frappée = flèche droite, Feinte = flèche en arc de cercle)">
                  {ATTACK_TYPES.map((at) => (
                    <button
                      key={at.id}
                      type="button"
                      className={`video-tab ${attackType === at.id ? 'active' : ''}`}
                      onClick={() => setAttackType(at.id)}
                    >
                      <svg width="20" height="10" aria-hidden="true" style={{ marginRight: 5, verticalAlign: 'middle' }}>
                        {at.id === 'feinte'
                          ? <path d="M 1 9 Q 10 -1 19 9" fill="none" stroke="currentColor" strokeWidth="2" />
                          : <line x1="1" y1="5" x2="19" y2="5" stroke="currentColor" strokeWidth="2" />}
                      </svg>
                      {at.label}
                    </button>
                  ))}
                </div>
              )}
              <div className="tj-toolbar-spacer" />
              <div className="tj-density-switch" role="group" aria-label="Taille des terrains">
                {[
                  { id: 'compact', label: 'S', title: 'Grille compacte (6–7 terrains par ligne)' },
                  { id: 'standard', label: 'M', title: 'Grille équilibrée (4–5 terrains par ligne)' },
                  { id: 'large', label: 'L', title: 'Grands terrains confortables (3–4 par ligne)' },
                ].map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className={`tj-density-btn ${gridDensity === d.id ? 'active' : ''}`}
                    onClick={() => setGridDensity(d.id)}
                    title={d.title}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              {sideShots.length > 0 && (
                <button
                  type="button"
                  className={`btn btn-sm ${onlyActivePlayers ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setOnlyActivePlayers((v) => !v)}
                  title="Afficher uniquement les joueurs ayant au moins une flèche tracée"
                >
                  Actifs ({new Set(sideShots.map((s) => Number(s.player_number))).size}/{roster.length})
                </button>
              )}
              <button
                type="button"
                className={`btn btn-sm ${flipped ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setFlipped((v) => !v)}
                title="Retourner tous les terrains à 180° (changement de côté)"
              >
                <ArrowDownUp size={13} /> Retourner
              </button>
              <button
                type="button"
                className={`btn btn-sm ${showHelp ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setShowHelp((v) => !v)}
                title="Afficher / masquer le guide de marquage"
              >
                ? Guide
              </button>
              {sideShots.length > 0 && (
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={clearKind}
                  title={`Effacer les flèches « ${kindLabel} » de ${currentName}`}
                >
                  <Trash size={13} /> Effacer
                </button>
              )}
            </div>

            {flash && <div className={`live-msg ${flash.ok ? 'ok' : 'err'}`}>{flash.text}</div>}

            {showHelp && (
              <div className="tj-help-banner">
                {kind === 'serve' ? (
                  <>
                    <strong>Services (terrain vertical · camp joueur en BAS ↑ adversaire en HAUT)</strong> · 1er clic : départ derrière la ligne du bas · 2e clic : arrivée en haut. Hors limites ou filet →{' '}
                    <strong>=</strong> (rouge auto) ; dans le terrain adverse →{' '}
                    <strong>#</strong> (vert), <strong>+</strong>, <strong>!</strong>, <strong>0</strong>, <strong>-</strong> (bleu) ou <strong>=</strong> (rouge).{' '}
                    <strong>Balle câblée (touche le filet)</strong> : placez le 2e point dans la zone transparente <em>BALLE CÂBLÉE</em> juste derrière le filet pour tracer un 3e point de chute de l’autre côté puis choisir la notation.
                  </>
                ) : (
                  <>
                    <strong>Attaque (terrain vertical · camp joueur en BAS ↑ adversaire en HAUT)</strong> · 1er clic dans une des 7 zones transparentes de départ (<em>4, Décalée, Fixe avant, Fixe arrière, 2, 6, 1</em> — aimantation automatique au bon point) · 2e clic : arrivée. Hors limites ou filet →{' '}
                    <strong>=</strong> (rouge auto). Dans le terrain → <strong>#</strong> (vert), <strong>+</strong> (bleu), <strong>0</strong> (orange) ou <strong>=</strong> (rouge).{' '}
                    <strong>Feinte</strong> : choisissez <em>Feinte</em> dans la barre ou dans la popup (touche <em>F</em>) pour la noter comme une attaque avec une flèche en arc de cercle.{' '}
                    <strong>Touche au bloc</strong> : placez le 2e point dans la bande horizontale <em>ZONE DE BLOC</em> juste derrière le filet pour tracer un 3e point
                    (OUT → <strong>#</strong> vert auto ; terrain adverse → <strong>#</strong>, <strong>+</strong>, <strong>0</strong> ou <strong>/</strong> ; retour dans le camp → <strong>+</strong>, <strong>0</strong> ou <strong>/</strong>).
                  </>
                )}
              </div>
            )}

            <div className="tj-recap tj-recap-bar">
              <span className="tj-recap-label">
                {kindLabel} — {currentName} · <strong>{sideShots.length}</strong> flèche{sideShots.length > 1 ? 's' : ''}
              </span>
              <span className="tj-orient-pill" title="Orientation verticale : cliquez sur « Retourner » au changement de côté">
                {flipped
                  ? `HAUT ▼ ${currentName} → BAS ${opponentName || 'Adversaire'}`
                  : `BAS ▲ ${currentName} → HAUT ${opponentName || 'Adversaire'}`}
              </span>
              <div className="tj-legend">
                {legendResults.map((r) => {
                  const count = recap[r.id] || 0;
                  return (
                    <span
                      key={r.id}
                      className={`tj-chip${count === 0 ? ' is-zero' : ''}`}
                      style={{ borderColor: r.color, color: r.color }}
                      title={r.label}
                    >
                      <strong className="pk-mono">{r.short}</strong>
                      <span>{count}</span>
                    </span>
                  );
                })}
              </div>
            </div>

            {roster.length === 0 ? (
              <div className="tj-empty">
                <p>Aucun joueur dans l’effectif de <strong>{currentName}</strong>.</p>
                <p className="dv-hint">
                  Ajoutez les joueurs (n°, nom, rôle) dans l’onglet Équipes : ils apparaîtront ici, un terrain vertical par joueur.
                </p>
                <button className="btn btn-primary" onClick={() => navigate('/teams')}>
                  <Users size={14} /> Ouvrir les équipes
                </button>
              </div>
            ) : visibleRoster.length === 0 ? (
              <div className="tj-empty">
                <p>Aucun joueur n’a encore de flèche en <strong>{kindLabel}</strong>.</p>
                <button className="btn btn-secondary btn-sm" onClick={() => setOnlyActivePlayers(false)}>
                  Afficher tout l’effectif ({roster.length})
                </button>
              </div>
            ) : (
              <div className={`tj-grid tj-density-${gridDensity}`}>
                {visibleRoster.map((player) => {
                  const playerShots = sideShots.filter((s) => Number(s.player_number) === player.number);
                  return (
                    <TrajectoryCourt
                      key={`${side}-${kind}-${player.number}`}
                      player={player}
                      kind={kind}
                      attackType={attackType}
                      teams={{ left: currentName, right: opponentName }}
                      shots={playerShots}
                      flipped={flipped}
                      onComplete={(from, to, outcome) => handleComplete(player, from, to, outcome)}
                      blockOutPending={
                        blockOutPending &&
                        blockOutPending.team_side === side &&
                        blockOutPending.kind === kind &&
                        Number(blockOutPending.player_number) === player.number
                          ? blockOutPending
                          : null
                      }
                      onCompleteBlockOut={handleCompleteBlockTouch}
                      onCancelBlockOut={() => setBlockOutPending(null)}
                      onRemoveLast={() => removeLastForPlayer(side, kind, player.number)}
                      onRegroup={(targetShots, newStart) => handleRegroup(player, targetShots, newStart)}
                      onDeleteShots={(targetShots) => handleDeleteSelected(player, targetShots)}
                      onChangeServeType={(targetShots, nextServeType) =>
                        handleChangeServeType(player, targetShots, nextServeType)
                      }
                      onChangeAttackType={(targetShots, nextAttackType) =>
                        handleChangeAttackType(player, targetShots, nextAttackType)
                      }
                    />
                  );
                })}
              </div>
            )}

            {roster.length > 0 && (
              <div className="report-wrap" style={{ marginTop: 18 }}>
                <table className="report report-compact tj-report-table">
                  <caption
                    style={{
                      captionSide: 'top',
                      textAlign: 'left',
                      padding: '0 0 8px',
                      fontSize: 12,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Tableau — {kindLabel} · {sideShots.length} flèche{sideShots.length > 1 ? 's' : ''}
                  </caption>
                  <thead>
                    <tr className="group-row">
                      <th className="name">Joueur</th>
                      {kind === 'serve' && <th>Services</th>}
                      {kind === 'attack' && <th>Attaque</th>}
                      <th>Total</th>
                      {legendResults.map((r) => (
                        <th key={r.id} style={{ color: r.color }}>{r.short}</th>
                      ))}
                      <th>Réussite (#)</th>
                      <th
                        title={
                          kind === 'serve'
                            ? 'Efficacité service : ((# + +) − =) / Total'
                            : 'Efficacité attaque : (# − =) / Total'
                        }
                      >
                        Efficacité
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.players.map((p) => (
                      <tr key={p.player_number}>
                        <td className="name">{p.player_number} · {p.name || `N°${p.player_number}`}</td>
                        {kind === 'serve' && <td>{p.serveTotal}</td>}
                        {kind === 'attack' && <td>{p.attackTotal}</td>}
                        <td><strong>{p.total}</strong></td>
                        {legendResults.map((r) => (
                          <td key={r.id}>{p.counts[r.id] || ''}</td>
                        ))}
                        <td>{p.total ? `${Math.round(p.successRate * 100)} %` : '—'}</td>
                        <td><strong>{p.total ? formatEffPct(p.efficiency) : '—'}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="team-row">
                      <td className="name">Total équipe</td>
                      {kind === 'serve' && <td>{summary.serveTotal}</td>}
                      {kind === 'attack' && <td>{summary.attackTotal}</td>}
                      <td><strong>{summary.total}</strong></td>
                      {legendResults.map((r) => (
                        <td key={r.id}>{summary.counts[r.id] || ''}</td>
                      ))}
                      <td>{summary.total ? `${Math.round(summary.successRate * 100)} %` : '—'}</td>
                      <td><strong>{summary.total ? formatEffPct(summary.efficiency) : '—'}</strong></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </motion.div>
        </div>
      </div>

      {/* Popup des notations DataVolley */}
      <AnimatePresence>
        {pending && (
          <motion.div
            className="modal-overlay"
            onClick={() => setPending(null)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <motion.div
              className="modal tj-result-modal"
              onClick={(event) => event.stopPropagation()}
              initial={{ opacity: 0, scale: 0.96, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 16 }}
              transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
            >
              <h2>
                {pending.afterBlock
                  ? 'Rebond après bloc — Notation DataVolley'
                  : pending.afterNetCord
                    ? 'Balle câblée (filet) — Notation DataVolley'
                    : 'Notation DataVolley'}
              </h2>
              <p className="tj-result-context">
                n°{pending.player_number}
                {pending.player?.name ? ` · ${pending.player.name}` : ''} · {kindLabelOf(pending.kind)}
                {pending.afterBlock
                  ? pending.inOpponentCourt
                    ? ' (touche au bloc — terrain adverse)'
                    : ' (touche au bloc — retour dans le camp)'
                  : ''}
                {pending.afterNetCord ? ' (balle câblée ayant franchi le filet)' : ''} · {currentName}
              </p>
              {pending.kind === 'serve' && (
                <div
                  className="dv-stat-tabs"
                  style={{ marginBottom: 12, justifyContent: 'center' }}
                  role="group"
                  aria-label="Type de service"
                >
                  {SERVE_TYPES.map((st) => {
                    const active = (pending.serve_type || serveType) === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        className={`video-tab ${active ? 'active' : ''}`}
                        onClick={() => {
                          setServeType(st.id);
                          setPending((prev) => (prev ? { ...prev, serve_type: st.id } : prev));
                        }}
                      >
                        <svg width="24" height="10" aria-hidden="true" style={{ marginRight: 6 }}>
                          <line
                            x1="1"
                            y1="5"
                            x2="23"
                            y2="5"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeDasharray={st.id === 'float' ? '3.5 2.5' : undefined}
                          />
                        </svg>
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {pending.kind === 'attack' && !pending.afterBlock && (
                <div
                  className="dv-stat-tabs"
                  style={{ marginBottom: 12, justifyContent: 'center' }}
                  role="group"
                  aria-label="Type d'attaque"
                >
                  {ATTACK_TYPES.map((at) => {
                    const active = (pending.attack_type || DEFAULT_ATTACK_TYPE) === at.id;
                    return (
                      <button
                        key={at.id}
                        type="button"
                        className={`video-tab ${active ? 'active' : ''}`}
                        onClick={() => {
                          setPending((prev) => (prev ? { ...prev, attack_type: at.id } : prev));
                        }}
                      >
                        <svg width="26" height="12" aria-hidden="true" style={{ marginRight: 6 }}>
                          {at.id === 'feinte'
                            ? <path d="M 1 10 Q 13 -1 25 10" fill="none" stroke="currentColor" strokeWidth="2" />
                            : <line x1="1" y1="6" x2="25" y2="6" stroke="currentColor" strokeWidth="2" />}
                        </svg>
                        {at.label}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="tj-result-grid">
                {popupChoices.map((rid) => {
                  const meta = resultMeta(rid, pending.kind);
                  const col = resultColor(rid, pending.kind);
                  const isFloat = pending.kind === 'serve' && (pending.serve_type || serveType) === 'float';
                  const isFeint = pending.kind === 'attack' && !pending.afterBlock && pending.attack_type === 'feinte';
                  return (
                    <button
                      key={rid}
                      type="button"
                      className="tj-result-btn"
                      style={{ borderColor: col, color: col }}
                      onClick={() => chooseResult(rid)}
                    >
                      <span
                        className="pk-mono"
                        style={{
                          fontSize: 20,
                          fontWeight: 900,
                          minWidth: 26,
                          textAlign: 'center',
                          lineHeight: 1,
                        }}
                      >
                        {meta.short}
                      </span>
                      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
                        <svg width="48" height="14" aria-hidden="true">
                          {isFeint ? (
                            <path d="M 2 11 Q 24 -2 46 11" fill="none" stroke={col} strokeWidth="2.4" />
                          ) : (
                            <line
                              x1="2"
                              y1="7"
                              x2="46"
                              y2="7"
                              stroke={col}
                              strokeWidth="2.4"
                              strokeDasharray={isFloat ? '3.5 2.5' : undefined}
                            />
                          )}
                        </svg>
                        <span style={{ fontSize: 12 }}>{meta.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="dv-hint">
                {pending.afterBlock
                  ? pending.inOpponentCourt
                    ? 'Le 3e point après le bloc est retombé dans le terrain adverse : choisissez # (vert), + (bleu), 0 (orange) ou / (contre gagnant, rouge). Vous pouvez aussi taper la touche directement au clavier.'
                    : 'Le 3e point après le bloc est retombé dans le camp : choisissez + (bleu), 0 (orange) ou / (contre gagnant, rouge). Vous pouvez aussi taper la touche directement au clavier.'
                  : pending.kind === 'serve'
                    ? 'Service DataVolley : # (vert), + / ! / 0 / - (bleu), = (rouge). Vous pouvez aussi taper directement la touche au clavier.'
                    : 'Attaque DataVolley : # (vert), + (bleu), 0 (orange), = (rouge). Touche F pour basculer Frappée / Feinte (flèche en arc de cercle), ou tapez directement la notation au clavier.'}
              </p>
              <button className="btn btn-secondary" onClick={() => setPending(null)}>Annuler (Échap)</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Réglage de la touche qui bascule Services ↔ Attaque */}
      <AnimatePresence>
        {showShortcuts && (
          <motion.div
            className="modal-overlay"
            onClick={() => setShowShortcuts(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <motion.div
              className="modal tj-shortcuts-modal"
              onClick={(event) => event.stopPropagation()}
              initial={{ opacity: 0, scale: 0.96, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 16 }}
              transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
            >
              <h2>Raccourcis — Trajectoires</h2>
              <ShortcutSettings shortcuts={shortcuts} onChange={setShortcuts} page="trajectory" />
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                <button className="btn btn-secondary" onClick={() => setShowShortcuts(false)}>Fermer</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
