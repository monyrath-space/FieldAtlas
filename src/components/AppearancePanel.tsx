import type { CSSProperties } from 'react';
import { Layers, MapPin, Monitor, Moon, RotateCcw, Sun } from 'lucide-react';
import {
  AppearancePrefs,
  DEFAULT_APPEARANCE_PREFS,
  ThemeMode,
  UiScale,
} from '../types/atlas';
import {
  DEFAULT_LABEL_BG_OPACITY,
  DEFAULT_LABEL_FONT_SIZE,
  MAX_LABEL_FONT_SIZE,
  MIN_LABEL_FONT_SIZE,
  isDarkBasemap,
  resolvePinLabelStyle,
} from '../utils/pinLabelStyle';

interface AppearancePanelProps {
  prefs: AppearancePrefs;
  onChange: (next: AppearancePrefs) => void;
  onResetLayout: () => void;
}

export function AppearancePanel({
  prefs,
  onChange,
  onResetLayout,
}: AppearancePanelProps) {
  const update = (patch: Partial<AppearancePrefs>) =>
    onChange({ ...prefs, ...patch });

  return (
    <div className="p-3.5 space-y-4 text-xs">
      <div className="space-y-1.5">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Theme
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'light', label: 'Light', icon: Sun },
              { id: 'dark', label: 'Dark', icon: Moon },
              { id: 'auto', label: 'Auto', icon: Monitor },
            ] as { id: ThemeMode; label: string; icon: typeof Sun }[]
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => update({ theme: id })}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-xl border text-[12px] font-medium transition-colors cursor-pointer ${
                prefs.theme === id
                  ? 'border-teal-600 bg-teal-700 text-white'
                  : 'border-slate-300/80 dark:border-slate-600 hover:bg-slate-900/5 dark:hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">Surface opacity</span>
            <span className="font-mono tabular-nums">{Math.round(prefs.glassOpacity * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.55}
            max={0.98}
            step={0.01}
            value={prefs.glassOpacity}
            onChange={(e) => update({ glassOpacity: Number(e.target.value) })}
            className="w-full accent-teal-600"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">Backdrop blur</span>
            <span className="font-mono tabular-nums">{prefs.glassBlur}px</span>
          </div>
          <input
            type="range"
            min={0}
            max={28}
            step={1}
            value={prefs.glassBlur}
            onChange={(e) => update({ glassBlur: Number(e.target.value) })}
            className="w-full accent-teal-600"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">Icon size</span>
            <span className="font-mono tabular-nums">{Math.round((prefs.iconScale ?? 1) * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={prefs.iconScale ?? 1}
            onChange={(e) => update({ iconScale: Number(e.target.value) })}
            className="w-full accent-teal-600"
          />
        </label>
      </div>

      <div className="space-y-1.5">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Interface scale
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(['compact', 'default', 'comfortable'] as UiScale[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => update({ uiScale: s })}
              className={`py-1.5 rounded-xl border text-[11px] font-medium capitalize cursor-pointer ${
                prefs.uiScale === s
                  ? 'border-teal-600 bg-teal-700 text-white'
                  : 'border-slate-300/80 dark:border-slate-600 hover:bg-slate-900/5 dark:hover:bg-white/10'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="pt-2 border-t border-slate-900/10 dark:border-white/10 space-y-2.5">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span>Show marker labels</span>
          <input
            type="checkbox"
            checked={prefs.showLabels}
            onChange={(e) => update({ showLabels: e.target.checked })}
            className="accent-teal-600"
          />
        </label>
        <div className="rounded-xl border border-slate-900/10 dark:border-white/10 bg-slate-900/[0.03] dark:bg-white/[0.04] p-2.5 space-y-2.5">
          {(() => {
            const labelFontSize = prefs.labelFontSize ?? DEFAULT_LABEL_FONT_SIZE;
            const labelBgOpacity = prefs.labelBgOpacity ?? DEFAULT_LABEL_BG_OPACITY;
            const isTransparent = labelBgOpacity <= 0.05;
            const onDarkMap = isDarkBasemap(prefs.basemap);
            const previewStyle = resolvePinLabelStyle({
              fontSize: labelFontSize,
              bgOpacity: labelBgOpacity,
              onDarkBasemap: onDarkMap,
            });
            return (
              <>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">Label text size</span>
                    <span className="font-mono tabular-nums">{labelFontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={MIN_LABEL_FONT_SIZE}
                    max={MAX_LABEL_FONT_SIZE}
                    step={1}
                    value={labelFontSize}
                    onChange={(e) => update({ labelFontSize: Number(e.target.value) })}
                    className="w-full accent-teal-600"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">Label background</span>
                    <span className="font-mono tabular-nums">
                      {isTransparent ? 'Transparent' : `${Math.round(labelBgOpacity * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.04}
                    value={labelBgOpacity}
                    onChange={(e) => update({ labelBgOpacity: Number(e.target.value) })}
                    className="w-full accent-teal-600"
                  />
                </label>

                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isTransparent}
                      onChange={(e) =>
                        update({
                          labelBgOpacity: e.target.checked ? 0 : DEFAULT_LABEL_BG_OPACITY,
                        })
                      }
                      className="accent-teal-600"
                    />
                    <span>Transparent background</span>
                  </label>
                  <div
                    className={`px-2 py-1 rounded-md flex items-center justify-center max-w-[120px] overflow-hidden ${
                      onDarkMap
                        ? 'bg-emerald-900/85'
                        : 'bg-slate-200/80 dark:bg-slate-800/80'
                    }`}
                  >
                    <span
                      className={previewStyle.className}
                      style={
                        Object.fromEntries(
                          previewStyle.styleAttr.split(';').map((entry) => {
                            const [k, v] = entry.split(':');
                            const reactKey = k.startsWith('--')
                              ? k
                              : k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
                            return [reactKey, v];
                          }),
                        ) as CSSProperties
                      }
                    >
                      Sample
                    </span>
                  </div>
                </div>
              </>
            );
          })()}
        </div>
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span>Hover tooltips</span>
          <input
            type="checkbox"
            checked={prefs.showHoverTooltips}
            onChange={(e) => update({ showHoverTooltips: e.target.checked })}
            className="accent-teal-600"
          />
        </label>
        <div className="space-y-1.5 pt-1">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Point display
          </span>
          <div role="group" aria-label="Point display mode" className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              aria-pressed={prefs.clusterEnabled}
              onClick={() => update({ clusterEnabled: true })}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-xl border text-[11px] font-medium cursor-pointer transition-colors ${
                prefs.clusterEnabled
                  ? 'border-teal-600 bg-teal-700 text-white'
                  : 'border-slate-300/80 dark:border-slate-600 hover:bg-slate-900/5 dark:hover:bg-white/10'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Group (counts)
            </button>
            <button
              type="button"
              aria-pressed={!prefs.clusterEnabled}
              onClick={() => update({ clusterEnabled: false })}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-xl border text-[11px] font-medium cursor-pointer transition-colors ${
                !prefs.clusterEnabled
                  ? 'border-teal-600 bg-teal-700 text-white'
                  : 'border-slate-300/80 dark:border-slate-600 hover:bg-slate-900/5 dark:hover:bg-white/10'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              Spread points
            </button>
          </div>
        </div>
      </div>

      <div className="pt-2 border-t border-slate-900/10 dark:border-white/10 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_APPEARANCE_PREFS, basemap: prefs.basemap })}
          className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl border border-slate-300/80 dark:border-slate-600 text-[11px] font-medium hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          Reset style
        </button>
        <button
          type="button"
          onClick={onResetLayout}
          className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl border border-slate-300/80 dark:border-slate-600 text-[11px] font-medium hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          Reset layout
        </button>
      </div>
    </div>
  );
}
