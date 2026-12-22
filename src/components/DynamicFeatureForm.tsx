import { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Paperclip,
  Save,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CategoryIconKey,
  CustomFieldDef,
  CustomFieldValues,
  FeatureAttachmentRecord,
  LocationRecord,
  MapLayer,
  PIN_COLOR_PALETTE,
  VectorFeature,
} from '../types/atlas';
import { CategoryIcon, GENERAL_ICON_OPTIONS } from './CategoryIcon';
import {
  buildDefaultFieldValues,
  isFieldVisible,
  validateCustomFields,
} from '../utils/dynamicSchema';
import { ConfirmDialog } from './ConfirmDialog';

interface DynamicFeatureFormProps {
  location: LocationRecord | null;
  vectorFeature: VectorFeature | null;
  layers: MapLayer[];
  currentLayerId: string | null;
  currentIcon?: CategoryIconKey | null;
  schemaFields: CustomFieldDef[];
  customValues: CustomFieldValues;
  attachments: FeatureAttachmentRecord[];
  locked?: boolean;
  onSaveLocation?: (
    id: string,
    patch: Partial<LocationRecord>,
    layerId: string | null,
    customFields: CustomFieldValues,
    iconOverride?: CategoryIconKey | null,
  ) => void;
  onSaveVector?: (
    id: string,
    patch: Partial<VectorFeature>,
    customFields: CustomFieldValues,
  ) => void;
  onAddAttachments: (files: FileList) => void;
  onUpdateAttachmentCaption: (attachmentId: string, caption: string) => void;
  onDeleteAttachment: (attachmentId: string) => void;
  onClose?: () => void;
}

export function DynamicFeatureForm({
  location,
  vectorFeature,
  layers,
  currentLayerId,
  currentIcon = null,
  schemaFields,
  customValues,
  attachments,
  locked = false,
  onSaveLocation,
  onSaveVector,
  onAddAttachments,
  onUpdateAttachmentCaption,
  onDeleteAttachment,
}: DynamicFeatureFormProps) {
  const featureId = location?.id || vectorFeature?.id || null;
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [color, setColor] = useState('#0F766E');
  const [iconOverride, setIconOverride] = useState<CategoryIconKey | null>(currentIcon);
  const [layerId, setLayerId] = useState<string | null>(currentLayerId);
  const [fieldsState, setFieldsState] = useState<CustomFieldValues>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [savedNotice, setSavedNotice] = useState(false);
  const [pendingAttachmentDelete, setPendingAttachmentDelete] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [lightboxAtt, setLightboxAtt] = useState<FeatureAttachmentRecord | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastSyncKeyRef = useRef<string | null>(null);

  const syncKey = featureId
    ? `${featureId}:${location ? `${location.version}:${location.updatedAt}:${location.color}` : vectorFeature ? `${vectorFeature.updatedAt}:${vectorFeature.color}` : ''}:${currentLayerId ?? ''}:${currentIcon ?? ''}`
    : null;

  useEffect(() => {
    if (!featureId || syncKey === lastSyncKeyRef.current) return;
    lastSyncKeyRef.current = syncKey;
    if (location) {
      setName(location.name);
      setNotes(location.notes);
      setColor(location.color);
      setIconOverride(currentIcon ?? null);
      setLayerId(currentLayerId);
      setFieldsState(buildDefaultFieldValues(schemaFields, customValues));
      setErrors({});
    } else if (vectorFeature) {
      setName(vectorFeature.name);
      setNotes(vectorFeature.notes);
      setColor(vectorFeature.color);
      setIconOverride(null);
      setLayerId(vectorFeature.layerId);
      setFieldsState(buildDefaultFieldValues(schemaFields, customValues));
      setErrors({});
    }
  }, [featureId, syncKey, location, vectorFeature, currentLayerId, currentIcon, schemaFields, customValues]);

  if (!location && !vectorFeature) {
    return (
      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
        Select any marker, line, polygon, or circle on the map to inspect or edit its fields and attachments.
      </div>
    );
  }

  const nonGroupLayers = layers.filter((l) => !l.isGroup);
  const visibleFields = [...schemaFields]
    .sort((a, b) => a.order - b.order)
    .filter((f) => isFieldVisible(f, fieldsState));

  const setField = (key: string, val: CustomFieldValues[string]) => {
    setFieldsState((prev) => ({ ...prev, [key]: val }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (locked) return;
    const cleanedName = name.trim();
    const validation = validateCustomFields(schemaFields, fieldsState);
    if (!cleanedName) validation.__name = 'Name is required.';
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    if (location && onSaveLocation) {
      onSaveLocation(
        location.id,
        { name: cleanedName, notes, color },
        layerId,
        fieldsState,
        iconOverride,
      );
    } else if (vectorFeature && onSaveVector) {
      onSaveVector(vectorFeature.id, { name: cleanedName, notes, color, layerId }, fieldsState);
    }
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const selectedLayerObj = layerId ? nonGroupLayers.find((l) => l.id === layerId) : undefined;
  const layerUsesUniformStyle =
    selectedLayerObj?.style?.mode === 'uniform' || selectedLayerObj?.style?.mode === 'sequence';

  return (
    <>
      <form onSubmit={handleSubmit} className="p-3.5 space-y-3.5 text-xs">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Name
          </label>
          <input
            type="text"
            value={name}
            disabled={locked}
            onChange={(e) => setName(e.target.value)}
            className="w-full h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-2.5 text-[13px] disabled:opacity-60"
          />
          {errors.__name && <p className="text-[11px] text-rose-600">{errors.__name}</p>}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Layer
            </label>
            <select
              value={layerId || ''}
              disabled={locked}
              onChange={(e) => setLayerId(e.target.value || null)}
              className="w-full h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-2 text-xs disabled:opacity-60"
            >
              <option value="">Default map layer</option>
              {nonGroupLayers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Color
            </label>
            <div className="flex items-center gap-1 h-8">
              <input
                type="color"
                value={color}
                disabled={locked}
                onChange={(e) => setColor(e.target.value)}
                className="w-8 h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-transparent cursor-pointer"
              />
              <div className="flex gap-1 overflow-x-auto">
                {PIN_COLOR_PALETTE.slice(0, 5).map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    disabled={locked}
                    onClick={() => setColor(c.hex)}
                    className="w-4 h-4 rounded-full border border-white/80 shrink-0 cursor-pointer"
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        {location && (
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Icon
              </label>
              {iconOverride && !locked && (
                <button
                  type="button"
                  onClick={() => setIconOverride(null)}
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
                  disabled={locked}
                  title={opt.label}
                  onClick={() => setIconOverride(opt.key as CategoryIconKey)}
                  className={`h-7 rounded-lg flex items-center justify-center border cursor-pointer disabled:opacity-50 ${
                    iconOverride === opt.key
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

        {layerUsesUniformStyle && selectedLayerObj && (
          <p className="text-[11px] px-2.5 py-1.5 rounded-lg bg-amber-500/12 border border-amber-500/25 text-amber-800 dark:text-amber-200 leading-snug">
            &ldquo;{selectedLayerObj.name}&rdquo; uses {selectedLayerObj.style?.mode === 'sequence' ? 'Sequence of numbers' : 'Uniform style'}, so its layer color and icon will override this pin&apos;s individual style.
          </p>
        )}

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Notes
          </label>
          <textarea
            rows={2}
            value={notes}
            disabled={locked}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 text-xs disabled:opacity-60"
          />
        </div>

        {visibleFields.length > 0 && (
          <div className="pt-2 border-t border-slate-900/10 dark:border-white/10 space-y-2.5">
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Custom fields
            </p>
            {visibleFields.map((field) => {
              const val = fieldsState[field.key];
              const err = errors[field.key];
              return (
                <div key={field.id} className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {field.label}
                    {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                  </label>
                  {field.type === 'long_text' ? (
                    <textarea
                      rows={2}
                      disabled={locked}
                      value={val !== null && val !== undefined ? String(val) : ''}
                      onChange={(e) => setField(field.key, e.target.value)}
                      className="w-full rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 text-xs"
                    />
                  ) : field.type === 'dropdown' ? (
                    <select
                      disabled={locked}
                      value={val !== null && val !== undefined ? String(val) : ''}
                      onChange={(e) => setField(field.key, e.target.value)}
                      className="w-full h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-2 text-xs"
                    >
                      <option value="">Select…</option>
                      {(field.options || []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : field.type === 'multi_select' ? (
                    <div className="flex flex-wrap gap-1.5">
                      {(field.options || []).map((opt) => {
                        const arr = Array.isArray(val) ? val : [];
                        const active = arr.includes(opt);
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={locked}
                            onClick={() =>
                              setField(
                                field.key,
                                active ? arr.filter((x) => x !== opt) : [...arr, opt],
                              )
                            }
                            className={`px-2 py-1 rounded-lg text-[11px] border cursor-pointer ${
                              active
                                ? 'border-teal-600 bg-teal-700 text-white'
                                : 'border-slate-300/80 dark:border-slate-600'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  ) : field.type === 'checkbox' ? (
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={locked}
                        checked={Boolean(val)}
                        onChange={(e) => setField(field.key, e.target.checked)}
                        className="accent-teal-600"
                      />
                      <span>Enabled</span>
                    </label>
                  ) : field.type === 'yes_no' ? (
                    <div className="flex gap-1.5">
                      {['Yes', 'No'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          disabled={locked}
                          onClick={() => setField(field.key, opt)}
                          className={`px-3 py-1 rounded-lg border text-[11px] cursor-pointer ${
                            val === opt
                              ? 'border-teal-600 bg-teal-700 text-white'
                              : 'border-slate-300/80 dark:border-slate-600'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <input
                      type={
                        field.type === 'number' || field.type === 'currency'
                          ? 'number'
                          : field.type === 'date'
                            ? 'date'
                            : field.type === 'time'
                              ? 'time'
                              : field.type === 'url'
                                ? 'url'
                                : 'text'
                      }
                      step={field.type === 'currency' ? '0.01' : undefined}
                      disabled={locked}
                      value={val !== null && val !== undefined ? String(val) : ''}
                      onChange={(e) =>
                        setField(
                          field.key,
                          field.type === 'number' || field.type === 'currency'
                            ? e.target.value === ''
                              ? null
                              : Number(e.target.value)
                            : e.target.value,
                        )
                      }
                      className="w-full h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-2.5 text-xs"
                    />
                  )}
                  {err && <p className="text-[11px] text-rose-600">{err}</p>}
                </div>
              );
            })}
          </div>
        )}

        <div className="pt-2 border-t border-slate-900/10 dark:border-white/10 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Attachments ({attachments.length})
            </p>
            {!locked && (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                <Paperclip className="w-3 h-3" />
                Attach files
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              multiple
              accept="image/*,.pdf,.doc,.docx,.txt,.csv"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onAddAttachments(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </div>

          {attachments.length > 0 && (
            <div className="grid grid-cols-2 gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="rounded-xl border border-slate-900/10 dark:border-white/10 overflow-hidden bg-white/50 dark:bg-slate-900/40"
                >
                  {att.kind === 'image' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setLightboxAtt(att);
                        setLightboxZoom(1);
                      }}
                      className="block w-full h-24 overflow-hidden cursor-zoom-in"
                    >
                      <img
                        src={att.dataUrl}
                        alt={att.caption || att.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : (
                    <a
                      href={att.dataUrl}
                      download={att.name}
                      className="flex flex-col items-center justify-center h-20 px-2 text-center hover:bg-slate-900/5 dark:hover:bg-white/5"
                    >
                      <FileText className="w-5 h-5 text-slate-500 mb-1" />
                      <span className="text-[10px] truncate w-full">{att.name}</span>
                    </a>
                  )}
                  <div className="p-1.5 flex items-center gap-1">
                    <input
                      type="text"
                      value={att.caption}
                      disabled={locked}
                      onChange={(e) => onUpdateAttachmentCaption(att.id, e.target.value)}
                      placeholder="Caption…"
                      className="flex-1 min-w-0 bg-transparent text-[10px] focus:outline-none"
                    />
                    {!locked && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachmentDelete({
                            id: att.id,
                            name: att.caption || att.name,
                          })
                        }
                        aria-label="Remove attachment"
                        className="text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {!locked && (
          <div className="pt-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-teal-700 dark:text-teal-400">
              {savedNotice ? 'Changes saved.' : ''}
            </span>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Save changes
            </button>
          </div>
        )}
      </form>

      {lightboxAtt && (
        <div
          className="fixed inset-0 z-[900] bg-slate-950/88 backdrop-blur-sm flex flex-col"
          onClick={() => setLightboxAtt(null)}
        >
          <div
            className="flex items-center justify-between px-4 py-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">{lightboxAtt.caption || lightboxAtt.name}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.max(0.5, z - 0.25))}
                className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono tabular-nums w-10 text-center">
                {Math.round(lightboxZoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.min(3, z + 0.25))}
                className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxAtt(null)}
                className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
                aria-label="Close gallery"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto flex items-center justify-center p-4">
            <img
              src={lightboxAtt.dataUrl}
              alt={lightboxAtt.caption || lightboxAtt.name}
              style={{ transform: `scale(${lightboxZoom})` }}
              className="max-w-full max-h-full object-contain transition-transform"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingAttachmentDelete !== null}
        title={`Remove attachment "${pendingAttachmentDelete?.name || ''}"?`}
        message="This file will be permanently removed from this feature and cannot be undone."
        confirmLabel="Remove"
        onCancel={() => setPendingAttachmentDelete(null)}
        onConfirm={() => {
          if (pendingAttachmentDelete) {
            onDeleteAttachment(pendingAttachmentDelete.id);
          }
          setPendingAttachmentDelete(null);
        }}
      />
    </>
  );
}
