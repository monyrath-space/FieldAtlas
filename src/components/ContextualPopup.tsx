import { useState } from 'react';
import {
  Check,
  Copy,
  CopyPlus,
  Crosshair,
  ExternalLink,
  FolderInput,
  GripVertical,
  History,
  Maximize2,
  Palette,
  Paperclip,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import {
  CategoryDefinition,
  CustomFieldDef,
  CustomFieldValues,
  LocationRecord,
  MapLayer,
  VectorFeature,
} from '../types/atlas';
import { formatCustomFieldValue } from '../utils/dynamicSchema';
import {
  computeCircleAreaSqMeters,
  computePolygonAreaSqMeters,
  computePolygonPerimeterMeters,
  computePolylineLengthMeters,
  formatArea,
  formatDistance,
} from '../utils/geometryMath';
import {
  FEATURE_LAYER_DRAG_TYPE,
  serializeFeatureLayerDragPayload,
} from '../utils/featureLayerDrag';

interface ContextualPopupProps {
  location: LocationRecord | null;
  vectorFeature: VectorFeature | null;
  anchorPoint: { x: number; y: number } | null;
  category?: CategoryDefinition;
  layers: MapLayer[];
  currentLayerId: string | null;
  schemaFields: CustomFieldDef[];
  customValues: CustomFieldValues;
  attachmentCount: number;
  isLocked?: boolean;
  onClose: () => void;
  onExpandWindow: () => void;
  onEdit: () => void;
  onRename: (nextName: string) => void;
  onStyle: () => void;
  onAttach: () => void;
  onDuplicate: () => void;
  onMoveLayer: (layerId: string | null) => void;
  onViewHistory: () => void;
  onZoomTo?: () => void;
  onDelete: () => void;
}

export function ContextualPopup({
  location,
  vectorFeature,
  anchorPoint,
  category,
  layers,
  currentLayerId,
  schemaFields,
  customValues,
  attachmentCount,
  isLocked = false,
  onClose,
  onExpandWindow,
  onEdit,
  onRename,
  onStyle,
  onAttach,
  onDuplicate,
  onMoveLayer,
  onViewHistory,
  onZoomTo,
  onDelete,
}: ContextualPopupProps) {
  const [copied, setCopied] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [movingLayer, setMovingLayer] = useState(false);

  if (!location && !vectorFeature) return null;

  const isMobile = typeof window !== 'undefined' ? window.innerWidth < 768 : false;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;

  const cardW = 308;
  const approxH = 300;
  let style: React.CSSProperties;
  if (isMobile || !anchorPoint) {
    style = {
      left: isMobile ? 12 : Math.round(vw / 2 - cardW / 2),
      right: isMobile ? 12 : undefined,
      bottom: isMobile ? 14 : undefined,
      top: isMobile ? undefined : Math.max(76, Math.round(vh / 2 - approxH / 2)),
      width: isMobile ? 'auto' : cardW,
    };
  } else {
    let left = anchorPoint.x + 18;
    if (left + cardW > vw - 16) left = anchorPoint.x - cardW - 18;
    left = Math.max(12, Math.min(left, vw - cardW - 12));
    let top = anchorPoint.y - 40;
    top = Math.max(68, Math.min(top, vh - approxH - 20));
    style = { left, top, width: cardW };
  }

  const title = location ? location.name : vectorFeature!.name;
  const accentColor = location ? location.color : vectorFeature!.color;
  const currentLayer = layers.find((l) => l.id === currentLayerId);
  const nonGroupLayers = layers.filter((l) => !l.isGroup);

  const primaryLat = location
    ? location.lat
    : vectorFeature?.coordinates[0]?.[0] ?? 0;
  const primaryLng = location
    ? location.lng
    : vectorFeature?.coordinates[0]?.[1] ?? 0;

  const handleCopyCoords = () => {
    const text = `${primaryLat.toFixed(6)}, ${primaryLng.toFixed(6)}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleFeatureDragStart = (event: React.DragEvent<HTMLButtonElement>) => {
    if (isLocked) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(
      FEATURE_LAYER_DRAG_TYPE,
      serializeFeatureLayerDragPayload({
        locationIds: location ? [location.id] : [],
        vectorIds: vectorFeature ? [vectorFeature.id] : [],
        label: title,
      }),
    );
    event.dataTransfer.setData('text/plain', title);
  };

  const commitRename = () => {
    const cleaned = draftName.trim();
    if (cleaned && cleaned !== title) onRename(cleaned);
    setRenaming(false);
  };

  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${primaryLat.toFixed(6)},${primaryLng.toFixed(6)}`;

  // Dynamic rows derived solely from existing schema + populated fields
  const dynamicRows = schemaFields
    .filter((f) => !f.hidden && customValues[f.key] !== undefined && customValues[f.key] !== null && customValues[f.key] !== '')
    .slice(0, 4)
    .map((f) => ({ label: f.label, value: formatCustomFieldValue(f, customValues[f.key]) }));

  const fallbackMeta: string[] = [];
  if (location) {
    if (category?.name) fallbackMeta.push(category.name);
    if (currentLayer?.name) fallbackMeta.push(currentLayer.name);
    if (location.status) fallbackMeta.push(location.status);
  } else if (vectorFeature) {
    fallbackMeta.push(vectorFeature.type.charAt(0).toUpperCase() + vectorFeature.type.slice(1));
    if (currentLayer?.name) fallbackMeta.push(currentLayer.name);
    if (vectorFeature.type === 'line' || vectorFeature.type === 'route') {
      fallbackMeta.push(formatDistance(computePolylineLengthMeters(vectorFeature.coordinates)));
    } else if (vectorFeature.type === 'polygon') {
      fallbackMeta.push(formatArea(computePolygonAreaSqMeters(vectorFeature.coordinates)));
      fallbackMeta.push(`${formatDistance(computePolygonPerimeterMeters(vectorFeature.coordinates))} perim`);
    } else if (vectorFeature.type === 'circle' && vectorFeature.radiusMeters) {
      fallbackMeta.push(`r ${formatDistance(vectorFeature.radiusMeters)}`);
      fallbackMeta.push(formatArea(computeCircleAreaSqMeters(vectorFeature.radiusMeters)));
    }
  }

  return (
    <div
      role="dialog"
      aria-label={`Details for ${title}`}
      style={style}
      className="fa-glass-window fixed z-[480] rounded-2xl overflow-hidden text-slate-900 dark:text-slate-100"
    >
      <div className="px-3.5 pt-3 pb-2.5 border-b border-slate-900/10 dark:border-white/10">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <span
              className="mt-1.5 w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: accentColor }}
            />
            <div className="min-w-0 flex-1">
              {renaming ? (
                <div className="flex items-center gap-1">
                  <input
                    autoFocus
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename();
                      if (e.key === 'Escape') setRenaming(false);
                    }}
                    className="w-full rounded-lg border border-teal-500 bg-white/80 dark:bg-slate-900/80 px-2 py-0.5 text-[13px] font-semibold focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={commitRename}
                    aria-label="Save name"
                    className="p-1 text-teal-700 dark:text-teal-400 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <h3
                  onDoubleClick={() => {
                    if (!isLocked) {
                      setDraftName(title);
                      setRenaming(true);
                    }
                  }}
                  title={isLocked ? title : 'Double-click to rename'}
                  className="text-[14px] font-semibold leading-snug break-words"
                >
                  {title}
                </h3>
              )}
              {fallbackMeta.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {fallbackMeta.join(' · ')}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {onZoomTo && (
              <button
                type="button"
                onClick={onZoomTo}
                title="Zoom to icon"
                aria-label="Zoom to icon"
                className="p-1 rounded-lg text-slate-500 hover:text-teal-700 hover:bg-slate-900/5 dark:text-slate-400 dark:hover:text-teal-400 dark:hover:bg-white/10 cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onExpandWindow}
              title="Open in floating window"
              aria-label="Expand details"
              className="p-1 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-900/5 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/10 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Dismiss"
              aria-label="Close pop-up"
              className="p-1 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-900/5 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="px-3.5 py-2.5 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
            {primaryLat.toFixed(6)}, {primaryLng.toFixed(6)}
          </span>
          <button
            type="button"
            onClick={handleCopyCoords}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer shrink-0"
          >
            {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        {(location?.notes || vectorFeature?.notes) && (
          <p className="text-[12px] text-slate-700 dark:text-slate-300 line-clamp-2 leading-relaxed">
            {location ? location.notes : vectorFeature!.notes}
          </p>
        )}

        {dynamicRows.length > 0 && (
          <dl className="pt-1 border-t border-slate-900/10 dark:border-white/10 space-y-1">
            {dynamicRows.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-2 text-[11px]">
                <dt className="text-slate-500 dark:text-slate-400 truncate">{row.label}</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200 truncate text-right">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {attachmentCount > 0 && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {attachmentCount} attachment{attachmentCount === 1 ? '' : 's'}
          </p>
        )}

        {movingLayer && !isLocked && (
          <div className="pt-1 border-t border-slate-900/10 dark:border-white/10 space-y-1">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Move to layer</p>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => {
                  onMoveLayer(null);
                  setMovingLayer(false);
                }}
                className="px-2 py-1 rounded-lg text-[11px] border border-slate-300 dark:border-slate-600 hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
              >
                Default
              </button>
              {nonGroupLayers.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => {
                    onMoveLayer(l.id);
                    setMovingLayer(false);
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] border hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer ${
                    l.id === currentLayerId
                      ? 'border-teal-600 text-teal-700 dark:text-teal-400 font-semibold'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {l.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="px-2 py-2 border-t border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-1 flex-wrap">
        <div className="flex items-center gap-0.5">
          {!isLocked && (
            <button
              type="button"
              onClick={onEdit}
              title="Edit details"
              aria-label="Edit"
              className="p-1.5 rounded-lg text-slate-700 hover:text-teal-700 hover:bg-teal-500/10 dark:text-slate-200 dark:hover:text-teal-400 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onStyle}
            title="Customize style"
            aria-label="Style"
            className="p-1.5 rounded-lg text-slate-700 hover:text-teal-700 hover:bg-teal-500/10 dark:text-slate-200 dark:hover:text-teal-400 cursor-pointer"
          >
            <Palette className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onAttach}
            title="Attachments"
            aria-label="Attach files"
            className="p-1.5 rounded-lg text-slate-700 hover:text-teal-700 hover:bg-teal-500/10 dark:text-slate-200 dark:hover:text-teal-400 cursor-pointer"
          >
            <Paperclip className="w-3.5 h-3.5" />
          </button>
          {!isLocked && (
            <button
              type="button"
              onClick={onDuplicate}
              title="Duplicate"
              aria-label="Duplicate"
              className="p-1.5 rounded-lg text-slate-700 hover:text-teal-700 hover:bg-teal-500/10 dark:text-slate-200 dark:hover:text-teal-400 cursor-pointer"
            >
              <CopyPlus className="w-3.5 h-3.5" />
            </button>
          )}
          {!isLocked && nonGroupLayers.length > 0 && (
            <button
              type="button"
              onClick={() => setMovingLayer((v) => !v)}
              title="Move to layer"
              aria-label="Move to layer"
              className="p-1.5 rounded-lg text-slate-700 hover:text-teal-700 hover:bg-teal-500/10 dark:text-slate-200 dark:hover:text-teal-400 cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5" />
            </button>
          )}
          {!isLocked && (
            <button
              type="button"
              draggable
              onDragStart={handleFeatureDragStart}
              title="Drag this item onto a layer in the Layers panel"
              aria-label="Drag to a layer"
              className="p-1.5 rounded-lg text-slate-700 hover:text-teal-700 hover:bg-teal-500/10 dark:text-slate-200 dark:hover:text-teal-400 cursor-grab active:cursor-grabbing"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </button>
          )}
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Open in Google Maps"
            aria-label="Open in Google Maps"
            className="p-1.5 rounded-lg text-slate-700 hover:text-teal-700 hover:bg-teal-500/10 dark:text-slate-200 dark:hover:text-teal-400"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            type="button"
            onClick={onViewHistory}
            title="View history"
            aria-label="History"
            className="p-1.5 rounded-lg text-slate-700 hover:text-teal-700 hover:bg-teal-500/10 dark:text-slate-200 dark:hover:text-teal-400 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
          </button>
        </div>

        {!isLocked && (
          <button
            type="button"
            onClick={onDelete}
            title="Delete"
            aria-label="Delete"
            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-500/10 dark:text-slate-400 dark:hover:text-rose-400 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
