import { useCallback, useEffect, useRef, useState } from 'react';
import { liveAPI } from '../../../services/api';
import { createSocket } from '../../../services/liveSocket';
import { computeVolleyStatsDelta, mergeVolleyStatsStates } from '../utils/statsSync';

const EMPTY_STATE = {
  players: [],
  opp: [],
  match: {
    us: '',
    opp: '',
    set: 1,
    scores: [{ u: 0, o: 0 }],
  },
  actions: [],
  oact: [],
};

/**
 * Consultation et écriture optimiste temps réel de l'état « Stats en direct ».
 * Utilisé aussi bien par Click & Scout (saisie tactile solo instantanée) que par
 * le Banc, le Plan de Jeu, les Tableaux et le Comparatif.
 */
export default function useFastDirectStatsState(sessionId, { enabled = true, readOnly = false } = {}) {
  const [state, setState] = useState(EMPTY_STATE);
  const [revision, setRevision] = useState(0);
  const [updatedBy, setUpdatedBy] = useState('');
  const [loading, setLoading] = useState(Boolean(sessionId && enabled));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const stateRef = useRef(EMPTY_STATE);
  const remoteStateRef = useRef(null);
  const revisionRef = useRef(0);
  const inFlightPullRef = useRef(false);
  const inFlightPushRef = useRef(false);
  const pushTimerRef = useRef(null);
  const clientIdRef = useRef(
    `fdcs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  );
  const pendingRef = useRef({
    hasPending: false,
    basePrevState: null,
    latestState: null,
    forceReplace: false,
  });

  const flushPushQueue = useCallback(async () => {
    if (readOnly || !sessionId) return;
    if (inFlightPushRef.current || !pendingRef.current.hasPending) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setError('Hors ligne : saisies conservées localement.');
      return;
    }

    inFlightPushRef.current = true;
    setSaving(true);
    try {
      while (pendingRef.current.hasPending) {
        const op = {
          basePrevState: pendingRef.current.basePrevState,
          latestState: pendingRef.current.latestState,
          forceReplace: pendingRef.current.forceReplace,
        };
        pendingRef.current = {
          hasPending: false,
          basePrevState: null,
          latestState: null,
          forceReplace: false,
        };

        const baseRevision = revisionRef.current;
        try {
          const res = await liveAPI.saveFastDirectStatsState(sessionId, {
            state: op.latestState,
            baseRevision,
            clientId: clientIdRef.current,
          });
          const savedRev = Number(res.data?.revision) || baseRevision + 1;
          const savedState = res.data?.state || op.latestState;
          revisionRef.current = savedRev;
          remoteStateRef.current = savedState;
          setRevision(savedRev);
          setUpdatedBy(res.data?.updatedByName || savedState?.updatedByName || '');
          setError('');
        } catch (err) {
          if (err?.response?.status === 409 && err.response.data?.state) {
            const remote = err.response.data.state;
            const remoteRev = Number(err.response.data.revision) || Number(remote.revision) || 0;
            const delta = computeVolleyStatsDelta(op.basePrevState, op.latestState);
            const merged = mergeVolleyStatsStates(remote, op.latestState, delta, op.forceReplace);
            const retry = await liveAPI.saveFastDirectStatsState(sessionId, {
              state: merged,
              baseRevision: remoteRev,
              clientId: clientIdRef.current,
            });
            const retryRev = Number(retry.data?.revision) || remoteRev + 1;
            const retryState = retry.data?.state || merged;
            revisionRef.current = retryRev;
            remoteStateRef.current = retryState;
            setRevision(retryRev);
            setUpdatedBy(retry.data?.updatedByName || retryState?.updatedByName || '');
            setError('');
            if (!pendingRef.current.hasPending) {
              stateRef.current = { ...EMPTY_STATE, ...retryState };
              setState(stateRef.current);
            }
          } else {
            pendingRef.current = {
              hasPending: true,
              basePrevState: op.basePrevState,
              latestState: pendingRef.current.hasPending
                ? pendingRef.current.latestState
                : op.latestState,
              forceReplace: Boolean(op.forceReplace || pendingRef.current.forceReplace),
            };
            throw err;
          }
        }
      }
    } catch (err) {
      setError(
        typeof navigator !== 'undefined' && !navigator.onLine
          ? 'Hors ligne : saisies conservées localement.'
          : err?.response?.data?.error || 'Synchronisation stats en attente…'
      );
    } finally {
      inFlightPushRef.current = false;
      setSaving(false);
    }
  }, [readOnly, sessionId]);

  const scheduleFlush = useCallback(
    (delayMs = 80) => {
      if (typeof window === 'undefined') return;
      if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = window.setTimeout(() => {
        pushTimerRef.current = null;
        flushPushQueue();
      }, delayMs);
    },
    [flushPushQueue]
  );

  /** Mise à jour locale instantanée (0 ms) + file de sauvegarde optimiste vers le serveur. */
  const updateState = useCallback(
    (updaterOrNext, { forceReplace = false } = {}) => {
      if (readOnly) return;
      const prev = stateRef.current;
      const next =
        typeof updaterOrNext === 'function' ? updaterOrNext(prev) : updaterOrNext;
      if (!next || next === prev) return;

      const normalizedNext = { ...EMPTY_STATE, ...next };
      stateRef.current = normalizedNext;
      setState(normalizedNext);

      try {
        if (typeof localStorage !== 'undefined' && sessionId) {
          localStorage.setItem(`volley_stats_fd_${sessionId}`, JSON.stringify(normalizedNext));
        }
      } catch {
        // ignore quota errors
      }

      const cur = pendingRef.current;
      pendingRef.current = {
        hasPending: true,
        basePrevState: cur.hasPending ? cur.basePrevState : remoteStateRef.current || prev,
        latestState: normalizedNext,
        forceReplace: Boolean(cur.forceReplace || forceReplace),
      };
      scheduleFlush(forceReplace ? 20 : 80);
    },
    [readOnly, scheduleFlush, sessionId]
  );

  const load = useCallback(
    async ({ silent = true } = {}) => {
      if (!sessionId || !enabled || inFlightPullRef.current) return;
      if (pendingRef.current.hasPending) {
        await flushPushQueue();
        return;
      }
      inFlightPullRef.current = true;
      if (!silent) setLoading(true);
      try {
        const res = await liveAPI.getFastDirectStatsState(sessionId);
        const next = res.data?.state || null;
        const nextRevision = Number(res.data?.revision ?? next?.revision) || 0;
        if (next && (nextRevision !== revisionRef.current || !remoteStateRef.current)) {
          revisionRef.current = nextRevision;
          remoteStateRef.current = next;
          const mergedView = { ...EMPTY_STATE, ...next };
          stateRef.current = mergedView;
          setState(mergedView);
          setRevision(nextRevision);
          setUpdatedBy(res.data?.updatedByName || next?.updatedByName || '');
        }
        setError('');
      } catch (err) {
        setError(err?.response?.data?.error || 'Statistiques en direct indisponibles.');
      } finally {
        inFlightPullRef.current = false;
        setLoading(false);
      }
    },
    [enabled, flushPushQueue, sessionId]
  );

  useEffect(() => {
    if (!sessionId || !enabled) return undefined;
    load({ silent: false });
    const socket = createSocket();
    const enter = () => {
      socket.emit('live:join', sessionId);
      load({ silent: true });
    };
    const onStatsUpdate = (payload = {}) => {
      if (payload.clientId && payload.clientId === clientIdRef.current) return;
      if (Number(payload.revision) !== revisionRef.current) load({ silent: true });
    };
    const onVisible = () => {
      if (typeof document !== 'undefined' && !document.hidden) load({ silent: true });
    };
    const onOnline = () => {
      if (pendingRef.current.hasPending) flushPushQueue();
      else load({ silent: false });
    };
    const onOffline = () => setError('Hors ligne : dernières statistiques conservées.');

    socket.on('connect', enter);
    socket.on('fast-direct:stats-update', onStatsUpdate);
    const timer = window.setInterval(() => load({ silent: true }), 5000);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current);
      window.clearInterval(timer);
      socket.off('connect', enter);
      socket.off('fast-direct:stats-update', onStatsUpdate);
      socket.disconnect();
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [enabled, flushPushQueue, load, sessionId]);

  return {
    state,
    revision,
    updatedBy,
    loading,
    saving,
    error,
    updateState,
    reload: () => load({ silent: false }),
  };
}
