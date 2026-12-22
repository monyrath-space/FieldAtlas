import { useEffect, useRef } from 'react';
import {
  Copy,
  CopyPlus,
  ExternalLink,
  MapPinPlus,
  Pencil,
  Ruler,
  Shapes,
  Trash2,
} from 'lucide-react';

export interface ContextMenuState {
  x: number;
  y: number;
  lat: number;
  lng: number;
  locationId?: string;
  vectorId?: string;
  featureName?: string;
  locked?: boolean;
}

interface RightClickMenuProps {
  menu: ContextMenuState | null;
  readOnly?: boolean;
  onClose: () => void;
  onAddPinHere: (lat: number, lng: number) => void;
  onStartDrawLine: () => void;
  onStartMeasure: () => void;
  onCopyCoords: (lat: number, lng: number) => void;
  onEditFeature?: () => void;
  onDuplicateFeature?: () => void;
  onDeleteFeature?: () => void;
}

export function RightClickMenu({
  menu,
  readOnly = false,
  onClose,
  onAddPinHere,
  onStartDrawLine,
  onStartMeasure,
  onCopyCoords,
  onEditFeature,
  onDuplicateFeature,
  onDeleteFeature,
}: RightClickMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const menuW = 220;
  const menuH = menu.locationId || menu.vectorId ? 240 : 195;
  const left = Math.max(8, Math.min(menu.x, vw - menuW - 8));
  const top = Math.max(8, Math.min(menu.y, vh - menuH - 8));
  const hasFeature = Boolean(menu.locationId || menu.vectorId);
  const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${menu.lat.toFixed(6)},${menu.lng.toFixed(6)}`;

  return (
    <div
      ref={ref}
      role="menu"
      style={{ left, top, width: menuW }}
      className="fa-glass-window fixed z-[700] rounded-xl py-1.5 text-[13px] text-slate-900 dark:text-slate-100"
    >
      <div className="px-3 py-1 border-b border-slate-900/10 dark:border-white/10 mb-1">
        {menu.featureName && (
          <p className="text-xs font-semibold truncate">{menu.featureName}</p>
        )}
        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {menu.lat.toFixed(6)}, {menu.lng.toFixed(6)}
        </p>
      </div>

      {hasFeature ? (
        <>
          {!menu.locked && !readOnly && onEditFeature && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onEditFeature();
                onClose();
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-slate-500" />
              Edit details
            </button>
          )}
          {!menu.locked && !readOnly && onDuplicateFeature && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onDuplicateFeature();
                onClose();
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <CopyPlus className="w-3.5 h-3.5 text-slate-500" />
              Duplicate
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onCopyCoords(menu.lat, menu.lng);
              onClose();
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-slate-500" />
            Copy coordinates
          </button>
          <a
            href={gmapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10"
          >
            <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
            Open in Google Maps
          </a>
          {!menu.locked && !readOnly && onDeleteFeature && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onDeleteFeature();
                onClose();
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer mt-1 border-t border-slate-900/10 dark:border-white/10 pt-2"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}
        </>
      ) : (
        <>
          {!readOnly && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onAddPinHere(menu.lat, menu.lng);
                  onClose();
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <MapPinPlus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                Add pin here
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onStartDrawLine();
                  onClose();
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <Shapes className="w-3.5 h-3.5 text-slate-500" />
                Draw line or shape
              </button>
            </>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onStartMeasure();
              onClose();
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Ruler className="w-3.5 h-3.5 text-slate-500" />
            Measure distance
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onCopyCoords(menu.lat, menu.lng);
              onClose();
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer border-t border-slate-900/10 dark:border-white/10 mt-1 pt-2"
          >
            <Copy className="w-3.5 h-3.5 text-slate-500" />
            Copy coordinates
          </button>
          <a
            href={gmapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10"
          >
            <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
            Open in Google Maps
          </a>
        </>
      )}
    </div>
  );
}
