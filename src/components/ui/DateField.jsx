import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';
import { todayISO, addDaysISO, daysInYearMonth } from '../../utils/format.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function parseISO(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m0: m - 1, d };
}

function toISO(y, m0, d) {
  return `${y}-${String(m0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function formatReadable(iso) {
  const p = parseISO(iso);
  if (!p) return '';
  return `${String(p.d).padStart(2, '0')} ${MONTHS[p.m0]} ${p.y}`;
}

export default function DateField({
  value = '',
  onChange,
  placeholder = 'Select date',
  required = false,
  clearable = false,
  size = 'md',
  surface = 'obsidian',
  className = ''
}) {
  const [open, setOpen] = useState(false);
  const [pickerView, setPickerView] = useState('days'); // 'days' | 'months' | 'years'
  const [coords, setCoords] = useState(null);
  const triggerRef = useRef(null);
  const popRef = useRef(null);
  const activeYearRef = useRef(null);

  const today = todayISO();
  const parsedVal = parseISO(value);
  const parsedToday = parseISO(today);

  const [viewYear, setViewYear] = useState(() => (parsedVal || parsedToday).y);
  const [viewMonth0, setViewMonth0] = useState(() => (parsedVal || parsedToday).m0);

  useEffect(() => {
    const p = parseISO(value);
    if (p) {
      setViewYear(p.y);
      setViewMonth0(p.m0);
    }
  }, [value]);

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popW = Math.min(280, window.innerWidth - 16);
    const popH = 324;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUp = spaceBelow < popH && rect.top > popH;
    let left = rect.left;
    if (left + popW > window.innerWidth - 8) left = window.innerWidth - popW - 8;
    left = Math.max(8, left);
    setCoords({
      top: openUp ? undefined : rect.bottom + 6,
      bottom: openUp ? window.innerHeight - rect.top + 6 : undefined,
      left,
      width: popW
    });
  }, []);

  useEffect(() => {
    if (!open) {
      setPickerView('days');
      return;
    }
    updateCoords();
    const onPointerDown = (e) => {
      if (
        triggerRef.current?.contains(e.target)
        || popRef.current?.contains(e.target)
      ) return;
      setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (pickerView !== 'days') setPickerView('days');
        else setOpen(false);
      }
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
  }, [open, pickerView, updateCoords]);

  useEffect(() => {
    if (open && pickerView === 'years' && activeYearRef.current) {
      activeYearRef.current.scrollIntoView({ block: 'center' });
    }
  }, [open, pickerView]);

  const shiftMonth = (delta) => {
    const dt = new Date(viewYear, viewMonth0 + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth0(dt.getMonth());
  };

  const firstWeekday = new Date(viewYear, viewMonth0, 1).getDay();
  const daysInMonth = daysInYearMonth(viewYear, viewMonth0);
  const currentYear = new Date().getFullYear();
  const yearOptions = [];
  for (let y = currentYear + 10; y >= 1940; y--) yearOptions.push(y);

  const heightCls = size === 'sm' ? 'h-9 text-xs' : 'h-10 text-xs';
  const bgCls = surface === 'card' ? 'bg-card hover:bg-slate-800/90' : 'bg-obsidian hover:bg-slate-900/90';

  return (
    <div className={`relative ${className}`}>
      {required ? (
        <input
          tabIndex={-1}
          value={value || ''}
          onChange={() => {}}
          required
          className="sr-only"
          aria-hidden="true"
        />
      ) : null}

      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full ${heightCls} ${bgCls} border rounded-xl pl-3 pr-2.5 flex items-center justify-between gap-2 text-left transition focus:outline-none ${
          open
            ? 'border-emerald-500/70 ring-2 ring-emerald-500/15 text-[#F1F5F9]'
            : 'border-slate-700/70 text-[#F1F5F9]'
        }`}
      >
        <span className={`truncate font-medium tabular-nums ${value ? 'text-[#F1F5F9]' : 'text-[#94A3B8]'}`}>
          {value ? formatReadable(value) : placeholder}
        </span>
        <CalendarDays className={`w-3.5 h-3.5 shrink-0 ${open ? 'text-emerald-400' : 'text-[#94A3B8]'}`} />
      </button>

      {open && coords && typeof document !== 'undefined' ? createPortal(
        <div
          ref={popRef}
          style={{
            position: 'fixed',
            top: coords.top,
            bottom: coords.bottom,
            left: coords.left,
            width: coords.width
          }}
          className="z-[90] bg-[#0B1626] border border-slate-700/85 rounded-2xl shadow-2xl shadow-black/85 p-3 space-y-2.5 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => (pickerView === 'days' ? shiftMonth(-1) : setViewYear((y) => Math.max(1940, y - 1)))}
              className="w-8 h-8 rounded-lg bg-obsidian border border-slate-800 hover:bg-slate-800 text-slate-300 flex items-center justify-center shrink-0 transition"
              title={pickerView === 'days' ? 'Previous Month' : 'Previous Year'}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-center gap-1.5 flex-1 justify-center">
              <button
                type="button"
                onClick={() => setPickerView((v) => (v === 'months' ? 'days' : 'months'))}
                className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 transition ${
                  pickerView === 'months'
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                    : 'bg-obsidian border-slate-700/70 text-[#F1F5F9] hover:border-slate-600'
                }`}
              >
                <span>{MONTHS[viewMonth0]}</span>
                <ChevronDown className={`w-3 h-3 text-[#94A3B8] transition-transform ${pickerView === 'months' ? 'rotate-180 text-emerald-400' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => setPickerView((v) => (v === 'years' ? 'days' : 'years'))}
                className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold tabular-nums inline-flex items-center gap-1 transition ${
                  pickerView === 'years'
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                    : 'bg-obsidian border-slate-700/70 text-[#F1F5F9] hover:border-slate-600'
                }`}
              >
                <span>{viewYear}</span>
                <ChevronDown className={`w-3 h-3 text-[#94A3B8] transition-transform ${pickerView === 'years' ? 'rotate-180 text-emerald-400' : ''}`} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => (pickerView === 'days' ? shiftMonth(1) : setViewYear((y) => Math.min(currentYear + 10, y + 1)))}
              className="w-8 h-8 rounded-lg bg-obsidian border border-slate-800 hover:bg-slate-800 text-slate-300 flex items-center justify-center shrink-0 transition"
              title={pickerView === 'days' ? 'Next Month' : 'Next Year'}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {pickerView === 'months' ? (
            <div className="grid grid-cols-3 gap-1.5 h-[216px] content-start py-1">
              {MONTHS.map((m, idx) => {
                const active = idx === viewMonth0;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setViewMonth0(idx);
                      setPickerView('days');
                    }}
                    className={`h-11 rounded-xl text-xs font-semibold transition ${
                      active
                        ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/25'
                        : 'bg-obsidian/70 border border-slate-800/80 text-slate-200 hover:bg-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          ) : pickerView === 'years' ? (
            <div className="grid grid-cols-3 gap-1.5 h-[216px] overflow-y-auto pr-0.5 py-0.5">
              {yearOptions.map((y) => {
                const active = y === viewYear;
                return (
                  <button
                    key={y}
                    ref={active ? activeYearRef : null}
                    type="button"
                    onClick={() => {
                      setViewYear(y);
                      setPickerView('days');
                    }}
                    className={`h-9 rounded-xl text-xs font-semibold tabular-nums transition ${
                      active
                        ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/25'
                        : y === parsedToday.y
                          ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-300'
                          : 'bg-obsidian/70 border border-slate-800/80 text-slate-200 hover:bg-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {y}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="h-[216px] flex flex-col justify-between">
              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-[#94A3B8]">
                {WEEKDAYS.map((w) => <span key={w} className="py-0.5">{w}</span>)}
              </div>
              <div className="grid grid-cols-7 gap-1 flex-1 content-start">
                {Array.from({ length: firstWeekday }).map((_, i) => <div key={`pad_${i}`} className="h-8" />)}
                {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
                  const iso = toISO(viewYear, viewMonth0, day);
                  const isSelected = iso === value;
                  const isToday = iso === today;
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => {
                        onChange(iso);
                        setOpen(false);
                      }}
                      className={`h-8 w-full rounded-lg text-xs tabular-nums flex items-center justify-center transition ${
                        isSelected
                          ? 'bg-emerald-500 text-slate-950 font-bold shadow-sm shadow-emerald-500/30'
                          : isToday
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 font-semibold'
                            : 'text-slate-200 hover:bg-slate-800/85'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-800/80">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => { onChange(today); setOpen(false); }}
                className="px-2.5 py-1 rounded-lg bg-obsidian border border-slate-800 hover:border-emerald-500/40 text-[10px] font-semibold text-emerald-400 transition"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => { onChange(addDaysISO(today, 1)); setOpen(false); }}
                className="px-2.5 py-1 rounded-lg bg-obsidian border border-slate-800 hover:border-slate-600 text-[10px] font-medium text-slate-300 transition"
              >
                Tomorrow
              </button>
            </div>
            {clearable && value ? (
              <button
                type="button"
                onClick={() => { onChange(''); setOpen(false); }}
                className="px-2.5 py-1 rounded-lg text-[10px] font-medium text-rose-400 hover:bg-rose-500/10 transition"
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>,
        document.body
      ) : null}
    </div>
  );
}
