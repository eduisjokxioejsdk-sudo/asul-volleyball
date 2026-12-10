import { useCallback, useEffect, useRef, useState } from 'react';
import { liveAPI } from '../../../services/api';
import { createSocket } from '../../../services/liveSocket';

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
 * Consultation temps réel de l'état « Stats en direct ».
 * Utilisé par le Banc, les Tableaux et le Comparatif. La saisie reste gérée
 * par FastDirectStatsPane, qui est l'unique rédacteur de cet état.
 */
export default function useFastDirectStatsState(sessionId, { enabled = true } = {}) {
  const [state, setState] = useState(EMPTY_STATE);
  const [revision, setRevision] = useState(0);
  const [updatedBy, setUpdatedBy] = useState('');
  const [loading, setLoading] = useState(Boolean(sessionId && enabled));
  const [error, setError] = useState('');
  const inFlightRef = useRef(false);
  const revisionRef = useRef(0);

  const load = useCallback(
    async ({ silent = true } = {}) => {
      if (!sessionId || !enabled || inFlightRef.current) return;
      inFlightRef.current = true;
      if (!silent) setLoading(true);
      try {
        const res = await liveAPI.getFastDirectStatsState(sessionId);
        const next = res.data?.state || null;
        const nextRevision = Number(res.data?.revision ?? next?.revision) || 0;
        if (next && nextRevision !== revisionRef.current) {
          revisionRef.current = nextRevision;
          setState({ ...EMPTY_STATE, ...next });
          setRevision(nextRevision);
          setUpdatedBy(res.data?.updatedByName || next?.updatedByName || '');
        }
        setError('');
      } catch (err) {
        setError(err?.response?.data?.error || 'Statistiques en direct indisponibles.');
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [enabled, sessionId]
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
      if (Number(payload.revision) !== revisionRef.current) load({ silent: true });
    };
    const onVisible = () => {
      if (typeof document !== 'undefined' && !document.hidden) load({ silent: true });
    };
    const onOnline = () => load({ silent: false });
    const onOffline = () => setError('Hors ligne : dernières statistiques conservées.');

    socket.on('connect', enter);
    socket.on('fast-direct:stats-update', onStatsUpdate);
    const timer = window.setInterval(() => load({ silent: true }), 5000);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.clearInterval(timer);
      socket.off('connect', enter);
      socket.off('fast-direct:stats-update', onStatsUpdate);
      socket.disconnect();
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [enabled, load, sessionId]);

  return {
    state,
    revision,
    updatedBy,
    loading,
    error,
    reload: () => load({ silent: false }),
  };
}
