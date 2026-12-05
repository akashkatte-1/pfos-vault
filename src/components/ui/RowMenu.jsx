import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';

export default function RowMenu({ onEdit, onDelete, extraItems = [], label = 'Row actions' }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  const updateCoords = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = 152;
    const estH = (extraItems.length + (onEdit ? 1 : 0) + (onDelete ? 1 : 0)) * 40 + 12;
    const openUp = (window.innerHeight - rect.bottom - 10) < estH && rect.top > estH;
    let left = rect.right - width;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    setCoords({
      top: openUp ? undefined : rect.bottom + 4,
      bottom: openUp ? window.innerHeight - rect.top + 4 : undefined,
      left,
      width
    });
  }, [extraItems.length, onDelete, onEdit]);

  useEffect(() => {
    if (!open) return;
    updateCoords();
    const onDown = (e) => {
      if (btnRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', updateCoords, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', updateCoords, true);
    };
  }, [open, updateCoords]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="w-11 h-11 rounded-xl flex items-center justify-center text-slate-300 hover:text-[#F1F5F9] hover:bg-slate-800/80 transition shrink-0"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      {open && coords && typeof document !== 'undefined' ? createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: coords.top,
            bottom: coords.bottom,
            left: coords.left,
            width: coords.width
          }}
          className="z-[95] bg-[#0B1626] border border-slate-700/85 rounded-xl shadow-2xl shadow-black/80 p-1.5 space-y-0.5"
        >
          {extraItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  item.onClick();
                }}
                className="w-full h-10 px-2.5 rounded-lg text-xs font-medium text-slate-200 hover:bg-slate-800 flex items-center gap-2.5 transition"
              >
                {Icon ? <Icon className="w-3.5 h-3.5 text-teal-400" /> : null}
                <span>{item.label}</span>
              </button>
            );
          })}
          {onEdit ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onEdit();
              }}
              className="w-full h-10 px-2.5 rounded-lg text-xs font-medium text-slate-200 hover:bg-slate-800 flex items-center gap-2.5 transition"
            >
              <Pencil className="w-3.5 h-3.5 text-sky-400" />
              <span>Edit</span>
            </button>
          ) : null}
          {onDelete ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onDelete();
              }}
              className="w-full h-10 px-2.5 rounded-lg text-xs font-medium text-rose-400 hover:bg-rose-500/15 flex items-center gap-2.5 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          ) : null}
        </div>,
        document.body
      ) : null}
    </>
  );
}
