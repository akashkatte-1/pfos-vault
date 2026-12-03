import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';

export default function SelectField({
  value,
  onChange,
  options = [],
  placeholder = 'Select...',
  size = 'md', // 'sm' (h-9) | 'md' (h-10)
  surface = 'obsidian', // 'obsidian' | 'card'
  className = '',
  align = 'left',
  ariaLabel
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const normalized = options.map((opt) =>
    typeof opt === 'object' && opt !== null
      ? { value: String(opt.value), label: opt.label ?? String(opt.value) }
      : { value: String(opt), label: String(opt) }
  );

  const current = normalized.find((o) => o.value === String(value ?? ''));

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estHeight = Math.min(248, normalized.length * 36 + 16);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUp = spaceBelow < estHeight && rect.top > estHeight;
    const width = Math.max(rect.width, 160);
    let left = align === 'right' ? rect.right - width : rect.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    setCoords({
      top: openUp ? undefined : rect.bottom + 6,
      bottom: openUp ? window.innerHeight - rect.top + 6 : undefined,
      left,
      minWidth: rect.width,
      maxWidth: Math.min(300, window.innerWidth - 16)
    });
  }, [align, normalized.length]);

  useEffect(() => {
    if (!open) return;
    updateCoords();
    const onPointerDown = (e) => {
      if (
        triggerRef.current?.contains(e.target)
        || menuRef.current?.contains(e.target)
      ) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onViewportChange = () => updateCoords();
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updateCoords]);

  const heightCls = size === 'sm' ? 'h-9 text-xs' : 'h-10 text-xs';
  const bgCls = surface === 'card' ? 'bg-card hover:bg-slate-800/90' : 'bg-obsidian hover:bg-slate-900/90';

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`w-full ${heightCls} ${bgCls} border rounded-xl pl-3 pr-2.5 flex items-center justify-between gap-2 text-left transition focus:outline-none ${
          open
            ? 'border-emerald-500/70 ring-2 ring-emerald-500/15 text-[#F1F5F9]'
            : 'border-slate-700/70 text-[#F1F5F9]'
        }`}
      >
        <span className={`truncate font-medium ${current ? 'text-[#F1F5F9]' : 'text-[#94A3B8]'}`}>
          {current ? current.label : placeholder}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-[#94A3B8] shrink-0 transition-transform duration-150 ${open ? 'rotate-180 text-emerald-400' : ''}`} />
      </button>

      {open && coords && typeof document !== 'undefined' ? createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: coords.top,
            bottom: coords.bottom,
            left: coords.left,
            minWidth: coords.minWidth,
            maxWidth: coords.maxWidth
          }}
          className="z-[90] bg-[#0B1626] border border-slate-700/85 rounded-xl shadow-2xl shadow-black/80 p-1.5 max-h-60 overflow-y-auto"
        >
          {normalized.map((opt) => {
            const selected = opt.value === String(value ?? '');
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-3 text-left transition ${
                  selected
                    ? 'bg-emerald-500/15 text-emerald-300 font-semibold'
                    : 'text-slate-200 hover:bg-slate-800/85'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {selected ? <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : null}
              </button>
            );
          })}
        </div>,
        document.body
      ) : null}
    </div>
  );
}
