import React, { useEffect, useRef, useState } from 'react';
import { Home, Wallet, ArrowLeftRight, CalendarRange, BarChart2 } from 'lucide-react';

const MOBILE_ITEMS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'timeline', label: 'Activity', icon: ArrowLeftRight },
  { id: 'planning', label: 'Plan', icon: CalendarRange },
  { id: 'analytics', label: 'Analytics', icon: BarChart2 }
];

export default function BottomNavigation({ activeTab, onSelectTab, isModalOpen = false }) {
  const [scrollHidden, setScrollHidden] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const lastYRef = useRef(0);

  // Reveal nav whenever user switches tabs
  useEffect(() => {
    setScrollHidden(false);
    lastYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;
  }, [activeTab]);

  // Auto-hide on downward scroll, reveal on upward scroll or near top
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    lastYRef.current = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY || 0;
      const delta = y - lastYRef.current;
      if (y < 24) {
        setScrollHidden(false);
      } else if (delta > 8) {
        setScrollHidden(true);
      } else if (delta < -6) {
        setScrollHidden(false);
      }
      lastYRef.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Auto-hide when virtual keyboard opens (visualViewport shrink or editable input focus)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const baseHeight = window.innerHeight;
    const checkViewport = () => {
      const vv = window.visualViewport;
      if (vv && baseHeight - vv.height > 140) {
        setKeyboardOpen(true);
      } else if (!document.activeElement || !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        setKeyboardOpen(false);
      }
    };
    const onFocusIn = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        const type = (e.target.getAttribute('type') || 'text').toLowerCase();
        if (!['checkbox', 'radio', 'button', 'submit', 'file'].includes(type)) {
          setKeyboardOpen(true);
        }
      }
    };
    const onFocusOut = () => {
      setTimeout(() => {
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
          setKeyboardOpen(false);
        }
      }, 80);
    };

    window.visualViewport?.addEventListener('resize', checkViewport);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      window.visualViewport?.removeEventListener('resize', checkViewport);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  const hidden = isModalOpen || scrollHidden || keyboardOpen;

  return (
    <nav
      aria-label="Primary Navigation"
      aria-hidden={hidden}
      className={`md:hidden kosh-floating-nav px-1.5 flex items-center justify-around gap-1 ${hidden ? 'kosh-floating-nav--hidden' : ''}`}
    >
      {MOBILE_ITEMS.map((item) => {
        const active = item.id === activeTab;
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`flex-1 h-11 flex flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-semibold transition-all duration-150 ${
              active
                ? 'bg-teal-400 text-slate-950 shadow-sm shadow-teal-500/25'
                : 'text-slate-300 hover:text-[#F1F5F9]'
            }`}
          >
            <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.4 : 2} />
            <span className="leading-none">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
