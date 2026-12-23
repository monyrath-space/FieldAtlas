import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Minus, X } from 'lucide-react';
import { FloatingWindowId, WindowGeometry } from '../types/atlas';
import { clampWindowBounds } from '../utils/geometryMath';

interface FloatingWindowProps {
  geometry: WindowGeometry;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  headerActions?: React.ReactNode;
  minWidth?: number;
  minHeight?: number;
  onChange: (id: FloatingWindowId, patch: Partial<WindowGeometry>) => void;
  onFocus: (id: FloatingWindowId) => void;
  onClose: (id: FloatingWindowId) => void;
  children: React.ReactNode;
}

export function FloatingWindow({
  geometry,
  title,
  subtitle,
  icon,
  headerActions,
  minWidth = 260,
  minHeight = 200,
  onChange,
  onFocus,
  onClose,
  children,
}: FloatingWindowProps) {
  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (!geometry.open || geometry.minimized) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;

  const clamped = geometry.maximized
    ? { x: 12, y: 64, width: Math.max(minWidth, vw - 24), height: Math.max(minHeight, vh - 122) }
    : clampWindowBounds(geometry, vw, vh, minWidth, minHeight);

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobile || geometry.maximized) return;
    if ((e.target as HTMLElement).closest('button, input, select, textarea, a')) return;
    onFocus(geometry.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: clamped.x,
      origY: clamped.y,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const next = clampWindowBounds(
      {
        x: drag.origX + dx,
        y: drag.origY + dy,
        width: clamped.width,
        height: clamped.height,
      },
      window.innerWidth,
      window.innerHeight,
      minWidth,
      minHeight,
    );
    onChange(geometry.id, { x: next.x, y: next.y });
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragRef.current = null;
  };

  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobile || geometry.maximized) return;
    e.stopPropagation();
    onFocus(geometry.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origW: clamped.width,
      origH: clamped.height,
    };
  };

  const handleResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const res = resizeRef.current;
    if (!res) return;
    const next = clampWindowBounds(
      {
        x: clamped.x,
        y: clamped.y,
        width: res.origW + (e.clientX - res.startX),
        height: res.origH + (e.clientY - res.startY),
      },
      window.innerWidth,
      window.innerHeight,
      minWidth,
      minHeight,
    );
    onChange(geometry.id, { width: next.width, height: next.height });
  };

  const handleResizeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    resizeRef.current = null;
  };

  const positionStyle: React.CSSProperties = isMobile
    ? {
        left: 0,
        right: 0,
        bottom: 0,
        width: '100%',
        height: geometry.maximized ? '90dvh' : '64dvh',
        zIndex: geometry.zIndex,
      }
    : {
        left: clamped.x,
        top: clamped.y,
        width: clamped.width,
        height: clamped.height,
        zIndex: geometry.zIndex,
      };

  return (
    <section
      aria-label={title}
      onPointerDown={() => onFocus(geometry.id)}
      style={positionStyle}
      className={`fa-glass-window fixed flex flex-col overflow-hidden text-slate-900 dark:text-slate-100 transition-shadow ${
        isMobile ? 'rounded-t-2xl border-b-0' : 'rounded-2xl'
      }`}
    >
      {isMobile && (
        <div className="flex justify-center pt-2 pb-0.5 shrink-0">
          <div className="h-1 w-10 rounded-full bg-gradient-to-r from-teal-400 via-cyan-400 to-indigo-400 opacity-75" />
        </div>
      )}
      {!isMobile && <div aria-hidden="true" className="h-[2.5px] w-full fa-spectrum-bar shrink-0" />}

      <header
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        onDoubleClick={() => {
          if (!isMobile) onChange(geometry.id, { maximized: !geometry.maximized });
        }}
        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 bg-gradient-to-r from-teal-50/75 via-sky-50/55 to-indigo-50/45 dark:from-teal-950/35 dark:via-sky-950/25 dark:to-indigo-950/25 border-b border-teal-500/12 dark:border-cyan-400/12 shrink-0 select-none ${
          isMobile || geometry.maximized ? '' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {icon && (
            <span className="shrink-0 w-7 h-7 rounded-lg bg-gradient-to-br from-teal-500/15 to-cyan-500/20 dark:from-teal-400/20 dark:to-sky-400/20 text-teal-700 dark:text-teal-300 flex items-center justify-center">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h2 className="text-[13px] font-bold tracking-tight truncate leading-tight">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate leading-tight">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {headerActions}
          <button
            type="button"
            onClick={() => onChange(geometry.id, { minimized: true, maximized: false })}
            aria-label={`Minimize ${title}`}
            title="Minimize to dock"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-900/5 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChange(geometry.id, { maximized: !geometry.maximized })}
            aria-label={geometry.maximized ? `Restore ${title}` : `Expand ${title}`}
            title={geometry.maximized ? 'Restore size' : 'Expand'}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-900/5 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            {geometry.maximized ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onClose(geometry.id)}
            aria-label={`Close ${title}`}
            title="Close"
            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-500/10 dark:text-slate-400 dark:hover:text-rose-400 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain min-h-0">
        {children}
      </div>

      {!isMobile && !geometry.maximized && (
        <div
          onPointerDown={handleResizeStart}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeEnd}
          onPointerCancel={handleResizeEnd}
          title="Drag to resize"
          aria-hidden="true"
          className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-1 text-slate-400/70 hover:text-teal-600 dark:hover:text-teal-400"
        >
          <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
            <path d="M7 1L1 7M7 4.5L4.5 7" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
          </svg>
        </div>
      )}
    </section>
  );
}
