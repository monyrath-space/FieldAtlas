import { useRef, useState } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import {
  CategoryIcon,
  createPinSvgMarkup,
  GENERAL_ICON_OPTIONS,
} from './CategoryIcon';
import { ConfirmDialog } from './ConfirmDialog';
import {
  CategoryIconKey,
  CustomFieldDef,
  DEFAULT_LAYER_STYLE,
  LayerStyleConfig,
  MapLayer,
  PIN_COLOR_PALETTE,
  StyleRule,
} from '../types/atlas';
import {
  DEFAULT_LABEL_BG_OPACITY,
  DEFAULT_LABEL_FONT_SIZE,
  MAX_LABEL_FONT_SIZE,
  MIN_LABEL_FONT_SIZE,
} from '../utils/pinLabelStyle';

interface StyleCustomizerPanelProps {
  layers: MapLayer[];
  layerFeatureCounts?: Record<string, number>;
  targetLayerId: string | null;
  onSelectTargetLayer: (layerId: string | null) => void;
  availableFields: CustomFieldDef[];
  selectedFeatureColor?: string;
  selectedFeatureIcon?: CategoryIconKey | null;
  selectedFeatureLayerId?: string | null;
  selectedFeatureName?: string;
  onUpdateLayerStyle: (layerId: string, style: LayerStyleConfig) => void;
  onUpdateSelectedFeatureColor?: (color: string) => void;
  onUpdateSelectedFeatureIcon?: (icon: CategoryIconKey | null) => void;
  onMoveSelectedFeatureToLayer?: (layerId: string | null) => void;
}

export function StyleCustomizerPanel({
  layers,
  layerFeatureCounts = {},
  targetLayerId,
  onSelectTargetLayer,
  availableFields,
  selectedFeatureColor,
  selectedFeatureIcon = null,
  selectedFeatureLayerId = null,
  selectedFeatureName,
  onUpdateLayerStyle,
  onUpdateSelectedFeatureColor,
  onUpdateSelectedFeatureIcon,
  onMoveSelectedFeatureToLayer,
}: StyleCustomizerPanelProps) {
  const nonGroupLayers = layers.filter((l) => !l.isGroup);
  const activeLayer = nonGroupLayers.find((l) => l.id === targetLayerId) || null;
  const selectedLayer = selectedFeatureLayerId
    ? nonGroupLayers.find((l) => l.id === selectedFeatureLayerId) || null
    : null;
  const selectedInUniformLayer =
    selectedLayer?.style?.mode === 'uniform' || selectedLayer?.style?.mode === 'sequence';
  const style: LayerStyleConfig = activeLayer?.style || {
    ...DEFAULT_LAYER_STYLE,
    color: activeLayer?.color || DEFAULT_LAYER_STYLE.color,
    icon: activeLayer?.icon || DEFAULT_LAYER_STYLE.icon,
  };

  const [ruleField, setRuleField] = useState('status');
  const [ruleOp, setRuleOp] = useState<StyleRule['operator']>('equals');
  const [ruleValue, setRuleValue] = useState('');
  const [ruleColor, setRuleColor] = useState('#2563EB');
  const [pendingRuleDelete, setPendingRuleDelete] = useState<{ id: string; label: string } | null>(
    null,
  );
  const iconUploadRef = useRef<HTMLInputElement>(null);

  const commit = (patch: Partial<LayerStyleConfig>) => {
    if (!activeLayer) return;
    onUpdateLayerStyle(activeLayer.id, { ...style, ...patch });
  };

  const handleUploadCustomIcon = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeLayer) return;
    if (file.size > 250 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        commit({ customIconDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const previewMarkup = createPinSvgMarkup(
    style.color,
    style.icon,
    false,
    Math.min(44, style.markerSize),
    style.opacity,
    style.customIconDataUrl,
    style.showLabel ? style.labelField || 'Label' : undefined,
    undefined,
    style.showLabel
      ? {
          fontSize: style.labelFontSize ?? DEFAULT_LABEL_FONT_SIZE,
          bgOpacity: style.labelBgOpacity ?? DEFAULT_LABEL_BG_OPACITY,
        }
      : undefined,
  );

  const ruleFieldOptions = [
    { key: 'status', label: 'Status' },
    { key: 'name', label: 'Name' },
    ...availableFields.map((f) => ({ key: f.key, label: f.label })),
  ];

  return (
    <div className="p-3.5 space-y-4 text-xs">
      {selectedFeatureName && onUpdateSelectedFeatureColor && (
        <div className="pb-3 border-b border-slate-900/10 dark:border-white/10 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold truncate">Selected: {selectedFeatureName}</p>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0 truncate max-w-[120px]">
              {selectedLayer ? selectedLayer.name : 'Default map layer'}
            </span>
          </div>
          {selectedInUniformLayer && selectedLayer && (
            <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/12 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
              <span className="leading-snug">
                &ldquo;{selectedLayer.name}&rdquo; uses {selectedLayer.style?.mode === 'sequence' ? 'Sequence of numbers' : 'Uniform style'}.
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateLayerStyle(selectedLayer.id, {
                    ...(selectedLayer.style || {
                      ...DEFAULT_LAYER_STYLE,
                      color: selectedLayer.color,
                      icon: selectedLayer.icon,
                    }),
                    mode: 'individual',
                  })
                }
                className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-medium shrink-0 cursor-pointer"
              >
                Use individual
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 items-center">
            {PIN_COLOR_PALETTE.map((c) => (
              <button
                key={c.hex}
                type="button"
                title={c.name}
                onClick={() => onUpdateSelectedFeatureColor(c.hex)}
                className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                  selectedFeatureColor === c.hex
                    ? 'border-slate-900 dark:border-white scale-110'
                    : 'border-white/80 dark:border-slate-800'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
            <input
              type="color"
              value={selectedFeatureColor || '#0F766E'}
              onChange={(e) => onUpdateSelectedFeatureColor(e.target.value)}
              aria-label="Custom feature color"
              className="w-6 h-6 rounded border border-slate-300 dark:border-slate-600 bg-transparent cursor-pointer"
            />
          </div>
          {onUpdateSelectedFeatureIcon && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Pin icon</span>
                {selectedFeatureIcon && (
                  <button
                    type="button"
                    onClick={() => onUpdateSelectedFeatureIcon(null)}
                    className="text-[10px] text-slate-500 hover:text-teal-700 dark:hover:text-teal-300 cursor-pointer"
                  >
                    Use default
                  </button>
                )}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {GENERAL_ICON_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    title={opt.label}
                    onClick={() => onUpdateSelectedFeatureIcon(opt.key as CategoryIconKey)}
                    className={`h-7 rounded-lg flex items-center justify-center border cursor-pointer ${
                      selectedFeatureIcon === opt.key
                        ? 'border-teal-600 bg-teal-500/15 text-teal-700 dark:text-teal-300'
                        : 'border-slate-300/60 dark:border-slate-700 hover:bg-slate-900/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <CategoryIcon icon={opt.key} className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Target layer style
        </label>
        <select
          value={targetLayerId || ''}
          onChange={(e) => onSelectTargetLayer(e.target.value || null)}
          className="w-full h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-2.5 text-xs"
        >
          <option value="">Select a layer to style…</option>
          {nonGroupLayers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name} ({layerFeatureCounts[l.id] || 0})
            </option>
          ))}
        </select>
        {activeLayer && selectedFeatureName && selectedFeatureLayerId !== activeLayer.id && onMoveSelectedFeatureToLayer && (
          <div className="px-2.5 py-2 rounded-lg bg-teal-500/10 border border-teal-500/25 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug">
              &ldquo;{selectedFeatureName}&rdquo; is not in &ldquo;{activeLayer.name}&rdquo;.
            </span>
            <button
              type="button"
              onClick={() => onMoveSelectedFeatureToLayer(activeLayer.id)}
              className="px-2 py-1 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-medium shrink-0 cursor-pointer"
            >
              Move here
            </button>
          </div>
        )}
      </div>

      {!activeLayer ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Create or select a layer in the Layers window to apply uniform colors, rule-based styling, custom uploaded icons, stroke dashes, or labels.
        </p>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/4 dark:bg-white/5">
            <div>
              <p className="text-[11px] font-semibold">Live preview</p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                {style.mode === 'uniform'
                  ? 'Uniform layer style'
                  : style.mode === 'sequence'
                    ? 'Stable numbered markers'
                  : style.mode === 'rule_based'
                    ? `${style.rules.length} active rules`
                    : 'Individual feature styles'}
              </p>
            </div>
            <div
              className="min-w-[54px] min-h-[54px] flex items-center justify-center"
              dangerouslySetInnerHTML={{ __html: previewMarkup }}
            />
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Group places by</p>
            <div className="grid grid-cols-2 gap-1">
            {(['uniform', 'sequence', 'individual', 'rule_based'] as LayerStyleConfig['mode'][]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => commit({ mode })}
                className={`py-1.5 rounded-lg text-[11px] font-medium border cursor-pointer ${
                  style.mode === mode
                    ? 'border-teal-600 bg-teal-700 text-white'
                    : 'border-slate-300/80 dark:border-slate-600 hover:bg-slate-900/5 dark:hover:bg-white/10'
                }`}
              >
                {mode === 'uniform'
                  ? 'Uniform style'
                  : mode === 'sequence'
                    ? 'Sequence of numbers'
                    : mode === 'individual'
                      ? 'Individual styles'
                      : 'By rule'}
              </button>
            ))}
            </div>
            <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
              {style.mode === 'sequence'
                ? 'Numbers are assigned by name within this layer and stay stable while you pan or zoom.'
                : style.mode === 'individual'
                  ? 'Each feature keeps its own color, icon, size, and label settings.'
                  : style.mode === 'uniform'
                    ? 'One color, icon, size, and label setup is applied to every feature in this layer.'
                    : 'Apply styles from values in your custom fields.'}
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Color</span>
            <div className="flex flex-wrap gap-1.5 items-center">
              {PIN_COLOR_PALETTE.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.name}
                  onClick={() => commit({ color: c.hex })}
                  className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                    style.color === c.hex
                      ? 'border-slate-900 dark:border-white scale-110'
                      : 'border-white/80 dark:border-slate-800'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
              <input
                type="color"
                value={style.color}
                onChange={(e) => commit({ color: e.target.value })}
                aria-label="Custom layer color"
                className="w-6 h-6 rounded border border-slate-300 dark:border-slate-600 bg-transparent cursor-pointer"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Icon</span>
              <div className="flex items-center gap-1.5">
                {style.customIconDataUrl && (
                  <button
                    type="button"
                    onClick={() => commit({ customIconDataUrl: undefined })}
                    className="text-[10px] text-rose-600 dark:text-rose-400 cursor-pointer"
                  >
                    Clear upload
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => iconUploadRef.current?.click()}
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  Upload icon
                </button>
                <input
                  ref={iconUploadRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                  onChange={handleUploadCustomIcon}
                />
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {GENERAL_ICON_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  title={opt.label}
                  onClick={() => commit({ icon: opt.key as CategoryIconKey, customIconDataUrl: undefined })}
                  className={`h-8 rounded-lg flex items-center justify-center border cursor-pointer ${
                    style.icon === opt.key && !style.customIconDataUrl
                      ? 'border-teal-600 bg-teal-500/15 text-teal-700 dark:text-teal-300'
                      : 'border-slate-300/60 dark:border-slate-700 hover:bg-slate-900/5 dark:hover:bg-white/10'
                  }`}
                >
                  <CategoryIcon icon={opt.key} className="w-3.5 h-3.5" />
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">Icon scale</span>
                <span className="font-mono tabular-nums">{Math.round((style.markerSize / 30) * 100)}%</span>
              </div>
              <input
                type="range"
                min={18}
                max={44}
                value={style.markerSize}
                onChange={(e) => commit({ markerSize: Number(e.target.value) })}
                className="w-full accent-teal-600"
              />
              <span className="block text-[10px] text-slate-400">Auto-scales with zoom</span>
            </label>
            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">Opacity</span>
                <span className="font-mono tabular-nums">{Math.round(style.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.25}
                max={1}
                step={0.05}
                value={style.opacity}
                onChange={(e) => commit({ opacity: Number(e.target.value) })}
                className="w-full accent-teal-600"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">Stroke width</span>
                <span className="font-mono tabular-nums">{style.strokeWidth}px</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={style.strokeWidth}
                onChange={(e) => commit({ strokeWidth: Number(e.target.value) })}
                className="w-full accent-teal-600"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">Fill opacity</span>
                <span className="font-mono tabular-nums">{Math.round(style.fillOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={style.fillOpacity}
                onChange={(e) => commit({ fillOpacity: Number(e.target.value) })}
                className="w-full accent-teal-600"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={style.showLabel}
                onChange={(e) => commit({ showLabel: e.target.checked })}
                className="accent-teal-600"
              />
              <span>Show labels</span>
            </label>
            <select
              value={style.strokeDash}
              onChange={(e) =>
                commit({ strokeDash: e.target.value as LayerStyleConfig['strokeDash'] })
              }
              aria-label="Line stroke style"
              className="h-7 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-2 text-[11px]"
            >
              <option value="solid">Solid line</option>
              <option value="dashed">Dashed line</option>
              <option value="dotted">Dotted line</option>
            </select>
          </div>

          {style.showLabel && (() => {
            const labelFontSize = style.labelFontSize ?? DEFAULT_LABEL_FONT_SIZE;
            const labelBgOpacity = style.labelBgOpacity ?? DEFAULT_LABEL_BG_OPACITY;
            const isTransparent = labelBgOpacity <= 0.05;
            const hasOverride =
              typeof style.labelFontSize === 'number' ||
              typeof style.labelBgOpacity === 'number';
            return (
              <div className="rounded-xl border border-slate-900/10 dark:border-white/10 bg-slate-900/[0.03] dark:bg-white/[0.04] p-2.5 space-y-2">
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">Text size</span>
                      <span className="font-mono tabular-nums">{labelFontSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={MIN_LABEL_FONT_SIZE}
                      max={MAX_LABEL_FONT_SIZE}
                      step={1}
                      value={labelFontSize}
                      onChange={(e) => commit({ labelFontSize: Number(e.target.value) })}
                      className="w-full accent-teal-600"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">Label bg</span>
                      <span className="font-mono tabular-nums">
                        {isTransparent ? 'Clear' : `${Math.round(labelBgOpacity * 100)}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.04}
                      value={labelBgOpacity}
                      onChange={(e) => commit({ labelBgOpacity: Number(e.target.value) })}
                      className="w-full accent-teal-600"
                    />
                  </label>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isTransparent}
                      onChange={(e) =>
                        commit({
                          labelBgOpacity: e.target.checked ? 0 : DEFAULT_LABEL_BG_OPACITY,
                        })
                      }
                      className="accent-teal-600"
                    />
                    <span>Transparent background</span>
                  </label>
                  {hasOverride && (
                    <button
                      type="button"
                      onClick={() =>
                        commit({ labelFontSize: undefined, labelBgOpacity: undefined })
                      }
                      className="text-[10px] text-slate-500 hover:text-teal-700 dark:hover:text-teal-300 cursor-pointer"
                    >
                      Use default
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {style.mode === 'rule_based' && (
            <div className="pt-2 border-t border-slate-900/10 dark:border-white/10 space-y-2">
              <p className="text-[11px] font-semibold">Styling rules</p>
              {style.rules.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-slate-900/4 dark:bg-white/5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0"
                      style={{ backgroundColor: r.color }}
                    />
                    <span className="truncate text-[11px]">
                      {r.fieldKey} {r.operator} &ldquo;{r.value}&rdquo;
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete rule ${r.fieldKey} ${r.operator} ${r.value}`}
                    onClick={() =>
                      setPendingRuleDelete({
                        id: r.id,
                        label: `${r.fieldKey} ${r.operator} "${r.value}"`,
                      })
                    }
                    className="text-slate-400 hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={ruleField}
                  onChange={(e) => setRuleField(e.target.value)}
                  className="h-7 rounded border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-1.5 text-[11px]"
                >
                  {ruleFieldOptions.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <select
                  value={ruleOp}
                  onChange={(e) => setRuleOp(e.target.value as StyleRule['operator'])}
                  className="h-7 rounded border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-1.5 text-[11px]"
                >
                  <option value="equals">equals</option>
                  <option value="not_equals">not equals</option>
                  <option value="contains">contains</option>
                  <option value="gt">&gt;</option>
                  <option value="lt">&lt;</option>
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={ruleColor}
                  onChange={(e) => setRuleColor(e.target.value)}
                  className="w-7 h-7 rounded border border-slate-300 dark:border-slate-600 bg-transparent cursor-pointer"
                />
                <input
                  type="text"
                  value={ruleValue}
                  onChange={(e) => setRuleValue(e.target.value)}
                  placeholder="Match value…"
                  className="flex-1 min-w-0 h-7 rounded border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-2 text-[11px]"
                />
                <button
                  type="button"
                  disabled={!ruleValue.trim()}
                  onClick={() => {
                    commit({
                      rules: [
                        ...style.rules,
                        {
                          id: `rule_${Date.now().toString(36)}`,
                          fieldKey: ruleField,
                          operator: ruleOp,
                          value: ruleValue.trim(),
                          color: ruleColor,
                        },
                      ],
                    });
                    setRuleValue('');
                  }}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-teal-700 text-white text-[11px] disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Add
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingRuleDelete !== null}
        title="Delete style rule?"
        message={`Remove the rule ${pendingRuleDelete?.label || ''}? Features matching this rule will use the default layer style instead.`}
        confirmLabel="Delete rule"
        onCancel={() => setPendingRuleDelete(null)}
        onConfirm={() => {
          if (pendingRuleDelete) {
            commit({ rules: style.rules.filter((x) => x.id !== pendingRuleDelete.id) });
          }
          setPendingRuleDelete(null);
        }}
      />
    </div>
  );
}
