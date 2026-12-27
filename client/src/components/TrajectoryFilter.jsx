// ============================================================================
// Menu de filtre par notations DataVolley pour la consultation des trajectoires.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Eye, EyeOff, Funnel, X } from './icons';

const MENU_WIDTH = 250;
const MENU_MARGIN = 12;

export default function TrajectoryFilter({ results, hidden, onToggle, onSetAll }) {
  const [open, setOpen] = useState(false);
  const [openRight, setOpenRight] = useState(false);
  const wrapRef = useRef(null);

  const placeMenu = useCallback(() => {
    const button = wrapRef.current?.querySelector('button');
    if (!button || typeof window === 'undefined') return;
    const rect = button.getBoundingClientRect();
    setOpenRight(rect.right - (MENU_WIDTH + MENU_MARGIN) < 8);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    placeMenu();
    window.addEventListener('resize', placeMenu);
    return () => window.removeEventListener('resize', placeMenu);
  }, [open, placeMenu]);

  const masked = new Set(hidden || []);
  const hiddenCount = (results || []).filter((r) => masked.has(r.id)).length;

  return (
    <div className="tj-filter-menu" ref={wrapRef}>
      <button
        type="button"
        className={`btn btn-sm ${hiddenCount > 0 ? 'btn-primary' : 'btn-secondary'}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Filtrer les trajectoires par notation DataVolley"
      >
        <Funnel size={14} /> Notations{hiddenCount > 0 ? ` (${hiddenCount} masquée${hiddenCount > 1 ? 's' : ''})` : ''}
      </button>

      {open && (
        <div className={`tj-filter-dropdown ${openRight ? 'open-right' : ''}`} role="menu">
          <div className="tj-filter-head">
            <strong>Notations DataVolley</strong>
            <button type="button" className="fp-close" onClick={() => setOpen(false)} aria-label="Fermer le menu">
              <X size={13} />
            </button>
          </div>

          <ul className="tj-filter-list">
            {(results || []).map((r) => {
              const visible = !masked.has(r.id);
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    className={`tj-filter-item ${visible ? 'on' : 'off'}`}
                    onClick={() => onToggle(r.id)}
                    title={visible ? `Masquer la notation ${r.short}` : `Afficher la notation ${r.short}`}
                  >
                    <span className="tj-filter-check">{visible ? <Check size={13} /> : <EyeOff size={13} />}</span>
                    <span className="tj-filter-dot" style={{ background: r.color }} />
                    <span className="tj-filter-label">{r.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="tj-filter-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSetAll([])}>
              <Eye size={13} /> Tout afficher
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSetAll((results || []).map((r) => r.id))}
            >
              <EyeOff size={13} /> Tout masquer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
