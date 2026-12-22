// ============================================================================
// MODE CORRECTION — marges de lecture vidéo, réparer les
// codes, compléter le match (avec coordonnées 100×100 Point 14).
// ============================================================================

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Clock, History, Settings, Target, Trash } from './icons';
import DvCodeList from './DvCodeList';
import AttackDirectionCourt from './AttackDirectionCourt';
import CodingQualityBadge from './CodingQualityBadge';
import { DV_ACTIONS, formatTimecode, validateAction } from '../utils/datavolley';
import { codeIssues, countIssuesByType, filterIssues, issuesByUid, nextIssue } from '../utils/codingTools';
import { handleCodeFieldKeyDown } from '../utils/keyboardRemap';
import useCodingKeyboard from '../hooks/useCodingKeyboard';

export default function DvCorrectionPane({
  videoNode,
  actions,
  rallies,
  issues,
  auditEntries = [],
  sync = {},
  onSyncPatch,
  onSeekAction,
  onPickZone,
  onDirection,
  directionMissing = 0,
  onDirectionMissing,
  onTimeShift,
  onSetTime,
  onSetExactTime,
  onRemove,
  onMove,
  roster,
  disabled = false,
  selectedUid = null,
  onSelect,
  actionSet,
  onEditCode,
  team1 = 'Domicile',
  team2 = 'Extérieur',
}) {
  const [reviewSkill, setReviewSkill] = useState('A');
  const [reviewIndex, setReviewIndex] = useState(0);
  const [severity, setSeverity] = useState('all');
  const [showAudit, setShowAudit] = useState(false);

  const issueList = useMemo(
    () => issues || codeIssues(actions, { roster, requireTimecode: false, enriched: true }),
    [issues, actions, roster]
  );
  const errors = issueList.filter((i) => i.severity === 'error').length;
  const warnings = issueList.length - errors;
  const visibleIssues = useMemo(() => filterIssues(issueList, severity), [issueList, severity]);
  const issueCounts = useMemo(() => countIssuesByType(issueList), [issueList]);

  const reviewList = useMemo(() => (actions || []).filter((a) => a.action === reviewSkill), [actions, reviewSkill]);
  const current = reviewList[Math.min(reviewIndex, Math.max(0, reviewList.length - 1))] || null;
  const directionAction = useMemo(
    () => (actions || []).find((a) => a.uid === selectedUid) || current || null,
    [actions, selectedUid, current]
  );
  const directionHistory = useMemo(() => {
    if (!directionAction) return [];
    return (actions || [])
      .filter(
        (a) =>
          a?.action === 'A' &&
          a.team === directionAction.team &&
          Number(a.player_number) === Number(directionAction.player_number) &&
          a.uid !== directionAction.uid &&
          (a.start_zone || a.start_x != null) &&
          (a.end_zone || a.end_x != null)
      )
      .map((a) => ({
        start: String(a.start_zone || ''),
        end: String(a.end_zone || ''),
        startX: a.start_x,
        startY: a.start_y,
        endX: a.end_x,
        endY: a.end_y,
      }));
  }, [actions, directionAction]);

  return (
    <div className="dvx-correct">
      <div className="dvx-main">
        <div className="dvx-stage">{videoNode}</div>
        <CodeStepper
          actions={actions}
          issueList={issueList}
          selectedUid={selectedUid}
          onSelect={onSelect}
          onSeekAction={onSeekAction}
          onTimeShift={onTimeShift}
          onSetTime={onSetTime}
          onSetExactTime={onSetExactTime}
          onEditCode={onEditCode}
          onPickZone={onPickZone}
          onRemove={onRemove}
          actionSet={actionSet}
          disabled={disabled}
        />
        <SyncTools
          sync={sync}
          onSyncPatch={onSyncPatch}
        />
        <ReviewTools
          reviewSkill={reviewSkill}
          setReviewSkill={(v) => {
            setReviewSkill(v);
            setReviewIndex(0);
          }}
          reviewIndex={reviewIndex}
          setReviewIndex={setReviewIndex}
          reviewList={reviewList}
          current={current}
          disabled={disabled}
          onSeekAction={onSeekAction}
          onPickZone={onPickZone}
        />
      </div>

      <aside className="dvx-side">
        <IssuePanel
          issueList={visibleIssues}
          allIssues={issueList}
          errors={errors}
          warnings={warnings}
          counts={issueCounts}
          severity={severity}
          onSeverity={setSeverity}
          actions={actions}
          onSeekAction={onSeekAction}
          current={current}
        />
        <section className="dvx-issues" style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <h5 style={{ display: 'flex', alignItems: 'center', gap: 7, margin: 0 }}>
              <History size={14} /> Historique des corrections
            </h5>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowAudit((value) => !value)}>
              {showAudit ? 'Masquer' : `Voir (${auditEntries.length})`}
            </button>
          </div>
          <p className="dv-hint" style={{ marginBottom: showAudit ? 8 : 0 }}>
            Les changements enregistrés indiquent qui a modifié le code et conservent l’ancienne valeur.
          </p>
          {showAudit && (auditEntries.length === 0 ? (
            <p className="dv-hint">Aucune modification historisée pour ce match.</p>
          ) : (
            <ol style={{ margin: 0, paddingLeft: 20, maxHeight: 230, overflowY: 'auto' }}>
              {auditEntries.map((entry) => {
                const action = actions.find((item) => item.sync_uuid && item.sync_uuid === entry.action_uuid)
                  || actions.find((item) => Number(item.action_index) === Number(entry.action_index));
                const beforeCode = entry.before?.code || '—';
                const afterCode = entry.after?.code || '—';
                return (
                  <li key={entry.id} style={{ marginBottom: 8, color: 'var(--text-secondary)', fontSize: 11 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ display: 'block', width: '100%', textAlign: 'left', whiteSpace: 'normal' }}
                      onClick={() => action && onSeekAction?.(action)}
                      disabled={!action}
                      title={action ? 'Aller à l’action actuelle' : 'Action supprimée ou remplacée'}
                    >
                      <strong>{entry.operation === 'updated' ? `${beforeCode} → ${afterCode}` : entry.operation === 'deleted' ? `${beforeCode} supprimé` : `${afterCode} ajouté`}</strong>
                      <span style={{ display: 'block', opacity: 0.8 }}>
                        {entry.actor_name || 'Utilisateur'} · {entry.created_at ? new Date(`${entry.created_at}Z`).toLocaleString() : 'date inconnue'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          ))}
        </section>
        <CodingQualityBadge actions={actions} />
        {directionAction && (
          <div className="dvx-direction">
            <h5>
              Direction & Coordonnées 100×100 de <code>{directionAction.code}</code>
            </h5>
            <AttackDirectionCourt
              key={directionAction.uid}
              side={directionAction.team === 'away' ? 'away' : 'home'}
              startZone={directionAction.start_zone}
              endZone={directionAction.end_zone}
              endSubzone={directionAction.end_subzone}
              startX={directionAction.start_x}
              startY={directionAction.start_y}
              midX={directionAction.mid_x}
              midY={directionAction.mid_y}
              endX={directionAction.end_x}
              endY={directionAction.end_y}
              history={directionHistory}
              playerLabel={`n°${String(directionAction.player_number || 0).padStart(2, '0')}`}
              teamName={directionAction.team === 'away' ? team2 : team1}
              opponentName={directionAction.team === 'away' ? team1 : team2}
              disabled={disabled}
              onChange={(payload) => onDirection?.(directionAction, payload.start, payload.end, payload)}
            />
          </div>
        )}
        <DvCodeList
          rallies={rallies}
          mode="correction"
          onSeek={onSeekAction}
          issues={issueList}
          editable
          selectedUid={selectedUid}
          onSelect={onSelect}
          onTimeShift={onTimeShift}
          onSetTime={onSetTime}
          onRemove={onRemove}
          onMove={onMove}
          actionSet={actionSet}
          autoScroll={false}
          directionMissing={directionMissing}
          onDirectionMissing={onDirectionMissing}
          onEditCode={onEditCode}
        />
      </aside>
    </div>
  );
}

/** Parse un timecode saisi en `mm:ss(.d)` ou en secondes (`123.5`). */
function parseTimecodeInput(raw) {
  const s = String(raw || '').trim().replace(',', '.');
  if (!s) return null;
  if (s.includes(':')) {
    const parts = s.split(':');
    if (parts.length !== 2) return null;
    const min = Number(parts[0]);
    const sec = Number(parts[1]);
    if (!Number.isFinite(min) || !Number.isFinite(sec) || min < 0 || sec < 0 || sec >= 60) return null;
    return min * 60 + sec;
  }
  const num = Number(s);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/** Défilement pas à pas des codes avec édition directe du code et du timecode. */
function CodeStepper({
  actions = [],
  issueList = [],
  selectedUid,
  onSelect,
  onSeekAction,
  onTimeShift,
  onSetTime,
  onSetExactTime,
  onEditCode,
  onPickZone,
  onRemove,
  actionSet,
  disabled = false,
}) {
  const { shortcuts, keymapProfile } = useCodingKeyboard();
  const [stepFilter, setStepFilter] = useState('issues'); // 'errors' | 'issues' | 'all'
  const lastIndexRef = useRef(0);

  const issueMap = useMemo(() => issuesByUid(issueList), [issueList]);

  const errorActions = useMemo(
    () => (actions || []).filter((a) => (issueMap.get(a.uid) || []).some((i) => i.severity === 'error')),
    [actions, issueMap]
  );
  const issueActions = useMemo(
    () => (actions || []).filter((a) => (issueMap.get(a.uid) || []).length > 0),
    [actions, issueMap]
  );

  const stepList = useMemo(() => {
    if (stepFilter === 'errors') return errorActions;
    if (stepFilter === 'issues') return issueActions;
    return actions || [];
  }, [stepFilter, errorActions, issueActions, actions]);

  const activeIndex = useMemo(() => {
    if (!stepList.length) return -1;
    const found = selectedUid ? stepList.findIndex((a) => a.uid === selectedUid) : -1;
    if (found >= 0) {
      lastIndexRef.current = found;
      return found;
    }
    return Math.min(lastIndexRef.current, stepList.length - 1);
  }, [stepList, selectedUid]);

  const current = activeIndex >= 0 ? stepList[activeIndex] : null;
  const currentIssues = current ? issueMap.get(current.uid) || [] : [];

  const [draftCode, setDraftCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [draftTime, setDraftTime] = useState('');
  const [timeError, setTimeError] = useState('');

  useEffect(() => {
    setDraftCode(current?.code || '');
    setCodeError('');
    setDraftTime(current?.timecode != null ? formatTimecode(current.timecode) : '');
    setTimeError('');
  }, [current?.uid, current?.code, current?.timecode]);

  const goTo = (idx) => {
    if (!stepList.length) return;
    const clamped = Math.max(0, Math.min(stepList.length - 1, idx));
    const target = stepList[clamped];
    if (!target) return;
    lastIndexRef.current = clamped;
    onSelect?.(target);
    if (target.timecode != null) onSeekAction?.(target);
  };

  const changeFilter = (nextFilter) => {
    setStepFilter(nextFilter);
    lastIndexRef.current = 0;
    const nextList = nextFilter === 'errors' ? errorActions : nextFilter === 'issues' ? issueActions : actions || [];
    if (nextList.length) {
      const first = nextList[0];
      onSelect?.(first);
      if (first.timecode != null) onSeekAction?.(first);
    }
  };

  const saveCode = () => {
    if (!current || disabled) return;
    const cleaned = draftCode.replace(/\s+/g, '').trim();
    const check = validateAction(cleaned);
    if (!check.valid) {
      setCodeError(check.labels || 'Code incomplet ou invalide.');
      return;
    }
    setCodeError('');
    onEditCode?.(current, cleaned);
  };

  const saveTime = () => {
    if (!current || disabled) return;
    const parsed = parseTimecodeInput(draftTime);
    if (parsed == null) {
      setTimeError('Format attendu : mm:ss ou secondes (ex. 12:34 ou 754.5)');
      return;
    }
    setTimeError('');
    if (onSetExactTime) {
      onSetExactTime(current, parsed);
    } else if (onTimeShift) {
      onTimeShift(current, parsed - Number(current.timecode || 0));
    }
  };

  const setLabel = current ? actionSet?.(current) ?? current.set_number : null;

  return (
    <div className="dvx-stepper">
      <div className="dvx-stepper-head">
        <h5>Correction pas à pas</h5>
        <div className="dvx-issue-filter" style={{ margin: 0 }}>
          {[
            ['errors', 'Erreurs', errorActions.length],
            ['issues', 'Erreurs + avert.', issueActions.length],
            ['all', 'Tous les codes', (actions || []).length],
          ].map(([key, label, total]) => (
            <button
              key={key}
              type="button"
              className={`dvm-btn dvm-mini ${stepFilter === key ? 'active' : ''}`}
              onClick={() => changeFilter(key)}
              aria-pressed={stepFilter === key}
            >
              {label} ({total})
            </button>
          ))}
        </div>
      </div>

      <div className="dvx-stepper-nav">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => goTo(activeIndex - 1)}
          disabled={activeIndex <= 0}
          title="Code précédent"
        >
          ◀ Précédent
        </button>
        <span className="dvx-review-count">
          {stepList.length ? `${activeIndex + 1} / ${stepList.length}` : '0 / 0'}
        </span>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => goTo(activeIndex + 1)}
          disabled={activeIndex < 0 || activeIndex >= stepList.length - 1}
          title="Code suivant"
        >
          Suivant ▶
        </button>
        {current && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onSeekAction?.(current)}
            disabled={current.timecode == null}
            title="Aller à ce moment dans la vidéo"
          >
            Voir vidéo
          </button>
        )}
        {current && setLabel != null && (
          <span className="dvx-offset">Set {setLabel} · #{current.action_index}</span>
        )}
      </div>

      {!current ? (
        <p className="dv-hint" style={{ margin: '6px 0 0' }}>
          {stepFilter === 'errors'
            ? 'Aucune erreur à corriger.'
            : stepFilter === 'issues'
            ? 'Aucune erreur ni avertissement à corriger.'
            : 'Aucune action codée dans ce match.'}
        </p>
      ) : (
        <div className="dvx-stepper-body">
          {currentIssues.length > 0 && (
            <div className="dvx-stepper-issues">
              {currentIssues.map((it, idx) => (
                <span key={`${it.issue}-${idx}`} className={`dvx-stepper-badge ${it.severity}`}>
                  <AlertTriangle size={11} /> {it.label}
                </span>
              ))}
            </div>
          )}

          <div className="dvx-stepper-row">
            <label className="dvx-stepper-field">
              <span>Code de la stat</span>
              <div className="dvx-stepper-input-group">
                <input
                  type="text"
                  className="dvx-stepper-code-input"
                  value={draftCode}
                  disabled={disabled}
                  onChange={(e) => {
                    setDraftCode(e.target.value);
                    if (codeError) setCodeError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      saveCode();
                      return;
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setDraftCode(current.code || '');
                      setCodeError('');
                      return;
                    }
                    handleCodeFieldKeyDown(e, {
                      value: draftCode,
                      setValue: setDraftCode,
                      shortcuts,
                      profile: keymapProfile,
                    });
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={saveCode}
                  disabled={disabled || draftCode.trim() === current.code}
                >
                  <Check size={13} /> Valider
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onPickZone?.(current)}
                  disabled={disabled}
                  title="Choisir la zone sur le terrain"
                >
                  <Target size={13} /> Zone
                </button>
              </div>
              {codeError && <span className="dvx-stepper-err">{codeError}</span>}
            </label>

            <label className="dvx-stepper-field">
              <span>Timecode vidéo</span>
              <div className="dvx-stepper-input-group">
                <input
                  type="text"
                  className="dvx-stepper-time-input"
                  placeholder="mm:ss ou s"
                  value={draftTime}
                  disabled={disabled}
                  onChange={(e) => {
                    setDraftTime(e.target.value);
                    if (timeError) setTimeError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      saveTime();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={saveTime}
                  disabled={disabled}
                  title="Appliquer le timecode saisi"
                >
                  <Clock size={13} /> OK
                </button>
                {[-1, -0.5, 0.5, 1].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onTimeShift?.(current, delta)}
                    disabled={disabled || current.timecode == null}
                    title={`Décaler de ${delta > 0 ? '+' : ''}${delta} s`}
                  >
                    {delta > 0 ? `+${delta}` : delta}s
                  </button>
                ))}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onSetTime?.(current)}
                  disabled={disabled}
                  title="Prendre la position actuelle de la vidéo"
                >
                  = Vidéo
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onRemove?.(current)}
                  disabled={disabled}
                  title="Supprimer cette action"
                >
                  <Trash size={13} />
                </button>
              </div>
              {timeError && <span className="dvx-stepper-err">{timeError}</span>}
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

/** Marges de lecture vidéo. */
function SyncTools({ sync, onSyncPatch }) {
  return (
    <div className="dvx-sync">
      <h5 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Settings size={14} /> Marges de lecture vidéo
      </h5>
      <div className="dvx-sync-row">
        <label className="dvx-filter">
          <span>Marge avant le point (s)</span>
          <input
            type="number"
            step="0.5"
            min="0"
            value={sync.lead_in ?? 4}
            onChange={(e) => onSyncPatch?.({ lead_in: Number(e.target.value) })}
          />
        </label>
        <label className="dvx-filter">
          <span>Marge après le point (s)</span>
          <input
            type="number"
            step="0.5"
            min="0"
            value={sync.lead_out ?? 3}
            onChange={(e) => onSyncPatch?.({ lead_out: Number(e.target.value) })}
          />
        </label>
      </div>
    </div>
  );
}

function ReviewTools({ reviewSkill, setReviewSkill, reviewIndex, setReviewIndex, reviewList, current, disabled, onSeekAction, onPickZone }) {
  return (
    <div className="dvx-review">
      <h5 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Target size={14} /> Compléter un match
      </h5>
      <p className="dv-hint">
        Reprenez une compétence action par action pour ajouter ce qui manque (la zone se saisit en cliquant le terrain).
      </p>
      <div className="dvx-sync-row">
        <label className="dvx-filter">
          <span>Compétence</span>
          <select value={reviewSkill} onChange={(e) => setReviewSkill(e.target.value)}>
            {DV_ACTIONS.map((a) => (
              <option key={a.code} value={a.code}>{a.label} ({a.code})</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setReviewIndex(Math.max(0, reviewIndex - 1))}
          disabled={reviewIndex <= 0}
          title="Action précédente"
        >
          ◀
        </button>
        <span className="dvx-review-count">
          {reviewList.length ? `${Math.min(reviewIndex + 1, reviewList.length)} / ${reviewList.length}` : 'aucune action'}
        </span>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setReviewIndex(Math.min(reviewList.length - 1, reviewIndex + 1))}
          disabled={reviewIndex >= reviewList.length - 1}
          title="Action suivante"
        >
          ▶
        </button>
      </div>
      {current ? (
        <div className="dvx-review-current">
          <button type="button" className="dvc-code" onClick={() => onSeekAction?.(current)} title="Voir l’action">
            <span className="dvc-tc">{formatTimecode(current.timecode)}</span>
            <span className="dvc-txt">{current.code}</span>
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onPickZone?.(current)} disabled={disabled}>
            <Target size={13} /> Choisir la zone
          </button>
        </div>
      ) : (
        <p className="dv-hint">Aucune action de cette compétence dans le match.</p>
      )}
    </div>
  );
}

function IssuePanel({
  issueList,
  allIssues = issueList,
  errors,
  warnings,
  counts = {},
  severity = 'all',
  onSeverity,
  actions,
  onSeekAction,
  current,
}) {
  const types = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const labelOf = (key) => (allIssues || []).find((i) => i.issue === key)?.label || key;
  return (
    <div className={`dvx-issues ${errors ? 'has-errors' : warnings ? 'has-warnings' : 'clean'}`}>
      <h5 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {allIssues.length ? <AlertTriangle size={14} /> : <Check size={14} />} Contrôle des codes
      </h5>
      <p className="dvx-issue-count">
        {allIssues.length === 0
          ? 'Aucune anomalie relevée : le codage est cohérent.'
          : `${errors} erreur(s) · ${warnings} avertissement(s)`}
      </p>
      {allIssues.length > 0 && (
        <div className="dvx-issue-filter">
          {[
            ['all', 'Tout', allIssues.length],
            ['error', 'Erreurs', errors],
            ['warning', 'Avertissements', warnings],
          ].map(([key, label, total]) => (
            <button
              key={key}
              type="button"
              className={`dvm-btn dvm-mini ${severity === key ? 'active' : ''}`}
              onClick={() => onSeverity?.(key)}
              aria-pressed={severity === key}
            >
              {label} ({total})
            </button>
          ))}
        </div>
      )}
      {types.length > 0 && (
        <div className="dvx-issue-types">
          {types.map(([key, total]) => (
            <span key={key} className="dvx-issue-type" title={labelOf(key)}>
              {labelOf(key)} · {total}
            </span>
          ))}
        </div>
      )}
      {allIssues.length > 0 && issueList.length === 0 && (
        <p className="dv-hint">Aucune anomalie pour ce filtre.</p>
      )}
      {issueList.length > 0 && (
        <>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              const next = nextIssue(issueList, current?.action_index ?? -1);
              const a = next ? (actions || []).find((x) => x.uid === next.uid) : null;
              if (a) onSeekAction?.(a);
            }}
          >
            <AlertTriangle size={13} /> Code suivant à corriger
          </button>
          <ul className="dvx-issue-list">
            {issueList.slice(0, 40).map((it, i) => (
              <li key={`${it.uid}-${it.issue}-${i}`} className={it.severity}>
                <button
                  type="button"
                  onClick={() => {
                    const a = (actions || []).find((x) => x.uid === it.uid);
                    if (a) onSeekAction?.(a);
                  }}
                >
                  <code>{it.code || '—'}</code>
                  <span>{it.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
