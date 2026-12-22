import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  CopyPlus,
  Download,
  Eye,
  EyeOff,
  FolderInput,
  FolderPlus,
  GripVertical,
  Layers,
  Lock,
  MoreVertical,
  Palette,
  Plus,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { CategoryIcon } from './CategoryIcon';
import { MapLayer, PIN_COLOR_PALETTE } from '../types/atlas';
import {
  getSortedSiblings,
  isDescendantLayer,
  normalizeMapLayers,
} from '../utils/layerOps';
import {
  FEATURE_LAYER_DRAG_TYPE,
  FeatureLayerDragPayload,
  parseFeatureLayerDragPayload,
} from '../utils/featureLayerDrag';

interface LayerManagerPanelProps {
  mapId: string;
  layers: MapLayer[];
  activeLayerId: string | null;
  totalLocationCount: number;
  unassignedCount: number;
  layerFeatureCounts: Record<string, number>;
  onSelectActiveLayer: (layerId: string | null) => void;
  onCreateLayer: (name: string, isGroup: boolean, parentId: string | null, color: string) => void;
  onUpdateLayer: (layerId: string, patch: Partial<MapLayer>) => void;
  onReorderLayer: (layerId: string, direction: 'up' | 'down') => void;
  onMoveLayerToParent: (
    layerId: string,
    nextParentId: string | null,
    beforeLayerId?: string | null,
  ) => void;
  onDuplicateLayer: (layerId: string) => void;
  onDeleteLayer: (layerId: string) => void;
  onOpenStyleForLayer: (layerId: string) => void;
  onMoveFeaturesToLayer: (payload: FeatureLayerDragPayload, layerId: string) => void;
  onImportToLayer: (layerId: string | null) => void;
  onExportLayer: (layerId: string | null) => void;
}

type DropHint = {
  targetId: string;
  position: 'before' | 'inside';
} | null;

export function LayerManagerPanel({
  mapId,
  layers,
  activeLayerId,
  totalLocationCount,
  unassignedCount,
  layerFeatureCounts,
  onSelectActiveLayer,
  onCreateLayer,
  onUpdateLayer,
  onReorderLayer,
  onMoveLayerToParent,
  onDuplicateLayer,
  onDeleteLayer,
  onOpenStyleForLayer,
  onMoveFeaturesToLayer,
  onImportToLayer,
  onExportLayer,
}: LayerManagerPanelProps) {
  const [newName, setNewName] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [parentId, setParentId] = useState<string>('');
  const [newColor, setNewColor] = useState(PIN_COLOR_PALETTE[0].hex);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<DropHint>(null);
  const [dropRootActive, setDropRootActive] = useState(false);
  const [featureDropTargetId, setFeatureDropTargetId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const normalizedLayers = useMemo(() => normalizeMapLayers(layers), [layers]);
  const groups = useMemo(
    () => normalizedLayers.filter((l) => l.isGroup),
    [normalizedLayers],
  );

  // Reset selected parent folder when switching maps or if the folder was deleted
  useEffect(() => {
    setParentId('');
    setOpenMenuId(null);
    setConfirmDeleteId(null);
  }, [mapId]);

  useEffect(() => {
    if (parentId && !groups.some((g) => g.id === parentId)) {
      setParentId('');
    }
  }, [groups, parentId]);

  // Close row action menu when clicking outside
  useEffect(() => {
    if (!openMenuId) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [openMenuId]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mapId) return;
    const cleaned = newName.trim();
    if (!cleaned) return;
    const validParent =
      !creatingGroup && parentId && groups.some((g) => g.id === parentId)
        ? parentId
        : null;
    onCreateLayer(cleaned, creatingGroup, validParent, newColor);
    setNewName('');
    // Rotate default color gently so consecutive layers are visually distinct
    const currentIdx = PIN_COLOR_PALETTE.findIndex(
      (p) => p.hex.toLowerCase() === newColor.toLowerCase(),
    );
    if (currentIdx >= 0) {
      setNewColor(PIN_COLOR_PALETTE[(currentIdx + 1) % PIN_COLOR_PALETTE.length].hex);
    }
  };

  const countForLayer = (layer: MapLayer): number => {
    if (!layer.isGroup) return layerFeatureCounts[layer.id] || 0;
    const children = normalizedLayers.filter((c) => c.parentId === layer.id);
    return children.reduce((sum, child) => sum + countForLayer(child), 0);
  };

  const canDropInto = (sourceId: string, targetFolderId: string): boolean => {
    if (sourceId === targetFolderId) return false;
    return !isDescendantLayer(normalizedLayers, sourceId, targetFolderId);
  };

  const clearDragState = () => {
    setDraggingId(null);
    setDropHint(null);
    setDropRootActive(false);
    setFeatureDropTargetId(null);
  };

  const renderLayerRow = (
    layer: MapLayer,
    siblings: MapLayer[],
    siblingIndex: number,
    depth = 0,
  ) => {
    const count = countForLayer(layer);
    const isActive = layer.id === activeLayerId;
    const isDragging = draggingId === layer.id;
    const isFirst = siblingIndex === 0;
    const isLast = siblingIndex === siblings.length - 1;
    const isDropBefore =
      dropHint?.targetId === layer.id && dropHint.position === 'before';
    const isDropInside =
      dropHint?.targetId === layer.id && dropHint.position === 'inside';
    const isFeatureDropTarget = featureDropTargetId === layer.id;
    const isMenuOpen = openMenuId === layer.id;

    const validMoveFolders = groups.filter(
      (g) => g.id !== layer.id && !isDescendantLayer(normalizedLayers, layer.id, g.id),
    );
    const childSiblings = layer.isGroup
      ? getSortedSiblings(normalizedLayers, layer.mapId, layer.id)
      : [];

    return (
      <div key={layer.id} className="relative">
        <div
          draggable={editingId !== layer.id}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', layer.id);
            setDraggingId(layer.id);
            setOpenMenuId(null);
          }}
          onDragEnd={clearDragState}
          onDragOver={(e) => {
            const isFeatureDrag = Array.from(e.dataTransfer.types).includes(FEATURE_LAYER_DRAG_TYPE);
            if (isFeatureDrag) {
              if (layer.isGroup || layer.locked) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setFeatureDropTargetId(layer.id);
              setDropHint(null);
              return;
            }
            if (!draggingId || draggingId === layer.id) return;
            if (isDescendantLayer(normalizedLayers, draggingId, layer.id)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const rect = e.currentTarget.getBoundingClientRect();
            const relY = e.clientY - rect.top;
            if (layer.isGroup && relY > rect.height * 0.3 && canDropInto(draggingId, layer.id)) {
              setDropHint({ targetId: layer.id, position: 'inside' });
            } else {
              setDropHint({ targetId: layer.id, position: 'before' });
            }
          }}
          onDragLeave={() => {
            if (dropHint?.targetId === layer.id) setDropHint(null);
            if (featureDropTargetId === layer.id) setFeatureDropTargetId(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const featurePayload = parseFeatureLayerDragPayload(
              e.dataTransfer.getData(FEATURE_LAYER_DRAG_TYPE),
            );
            if (featurePayload) {
              if (!layer.isGroup && !layer.locked) {
                onMoveFeaturesToLayer(featurePayload, layer.id);
              }
              clearDragState();
              return;
            }
            const sourceId = e.dataTransfer.getData('text/plain') || draggingId;
            if (!sourceId || sourceId === layer.id) {
              clearDragState();
              return;
            }
            if (dropHint?.position === 'inside' && layer.isGroup && canDropInto(sourceId, layer.id)) {
              onMoveLayerToParent(sourceId, layer.id, null);
            } else {
              onMoveLayerToParent(sourceId, layer.parentId ?? null, layer.id);
            }
            clearDragState();
          }}
          onClick={() => {
            if (layer.isGroup) {
              onUpdateLayer(layer.id, { collapsed: !layer.collapsed });
            } else {
              onSelectActiveLayer(isActive ? null : layer.id);
            }
          }}
          style={{ paddingLeft: 6 + depth * 18 }}
          className={`flex items-center gap-1 pr-1.5 py-1.5 border-b border-slate-900/5 dark:border-white/5 transition-colors cursor-pointer ${
            isDragging ? 'opacity-40' : ''
          } ${
            isDropBefore ? 'border-t-2 border-t-teal-600 dark:border-t-teal-400' : ''
          } ${
            isDropInside
              ? 'bg-teal-500/20 dark:bg-teal-400/20 ring-1 ring-inset ring-teal-500'
              : isFeatureDropTarget
                ? 'bg-teal-500/20 dark:bg-teal-400/20 ring-2 ring-inset ring-teal-500'
              : isActive
                ? 'bg-teal-500/12 dark:bg-teal-400/15'
                : 'hover:bg-slate-900/5 dark:hover:bg-white/5'
          }`}
        >
          <span
            title="Drag to reorder or move into a folder"
            className="text-slate-400/80 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <GripVertical className="w-3.5 h-3.5" />
          </span>

          {layer.isGroup ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateLayer(layer.id, { collapsed: !layer.collapsed });
              }}
              aria-label={layer.collapsed ? 'Expand folder' : 'Collapse folder'}
              className="p-0.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer shrink-0"
            >
              {layer.collapsed ? (
                <ChevronRight className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <span
              className="w-5 h-5 rounded-md flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${layer.color}20`, color: layer.color }}
            >
              <CategoryIcon icon={layer.icon} className="w-3 h-3" />
            </span>
          )}

          <div className="min-w-0 flex-1 pl-0.5">
            {editingId === layer.id ? (
              <input
                autoFocus
                type="text"
                value={draftName}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={() => {
                  const cleaned = draftName.trim();
                  if (cleaned) onUpdateLayer(layer.id, { name: cleaned });
                  setEditingId(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const cleaned = draftName.trim();
                    if (cleaned) onUpdateLayer(layer.id, { name: cleaned });
                    setEditingId(null);
                  } else if (e.key === 'Escape') {
                    setEditingId(null);
                  }
                }}
                className="w-full rounded border border-teal-500 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-xs focus:outline-none"
              />
            ) : (
              <div
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setDraftName(layer.name);
                  setEditingId(layer.id);
                }}
                className="flex items-baseline gap-1.5 min-w-0"
                title={`${layer.name} — double-click to rename`}
              >
                <span className={`text-[13px] truncate ${layer.isGroup ? 'font-semibold' : 'font-medium'}`}>
                  {layer.name}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {count}
                </span>
              </div>
            )}
          </div>

          <div
            className="flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => onUpdateLayer(layer.id, { visible: !layer.visible })}
              title={layer.visible ? 'Hide layer' : 'Show layer'}
              aria-label={layer.visible ? 'Hide layer' : 'Show layer'}
              className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
            >
              {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 opacity-60" />}
            </button>
            <button
              type="button"
              onClick={() => onUpdateLayer(layer.id, { locked: !layer.locked })}
              title={layer.locked ? 'Unlock layer' : 'Lock layer'}
              aria-label={layer.locked ? 'Unlock layer' : 'Lock layer'}
              className={`p-1 rounded cursor-pointer ${
                layer.locked
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-400 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              {layer.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            </button>
            {!layer.isGroup && (
              <button
                type="button"
                onClick={() => onOpenStyleForLayer(layer.id)}
                title="Style layer"
                aria-label="Style layer"
                className="p-1 rounded text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpenMenuId((prev) => (prev === layer.id ? null : layer.id))}
              title="Layer actions (move, reorder, duplicate, delete)"
              aria-label={`Actions for ${layer.name}`}
              aria-expanded={isMenuOpen}
              className={`p-1 rounded cursor-pointer ${
                isMenuOpen
                  ? 'bg-teal-600/15 text-teal-700 dark:text-teal-300'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
          </div>
          {isFeatureDropTarget && (
            <span className="text-[10px] font-semibold text-teal-700 dark:text-teal-300 shrink-0">
              Drop to move
            </span>
          )}
        </div>

        {isMenuOpen && (
          <div
            ref={menuContainerRef}
            onClick={(e) => e.stopPropagation()}
            className="mx-2 my-1 p-1.5 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-lg text-xs space-y-1"
          >
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={isFirst}
                onClick={() => {
                  onReorderLayer(layer.id, 'up');
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5" />
                Move up
              </button>
              <button
                type="button"
                disabled={isLast}
                onClick={() => {
                  onReorderLayer(layer.id, 'down');
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              >
                <ArrowDown className="w-3.5 h-3.5" />
                Move down
              </button>
            </div>

            {(layer.parentId !== null || validMoveFolders.length > 0) && (
              <div className="flex items-center gap-1.5 px-1 pt-1">
                <FolderInput className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <select
                  aria-label="Move to folder"
                  value={layer.parentId || ''}
                  onChange={(e) => {
                    const nextParent = e.target.value || null;
                    onMoveLayerToParent(layer.id, nextParent, null);
                    setOpenMenuId(null);
                  }}
                  className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-1.5 py-1 text-xs"
                >
                  <option value="">Top level</option>
                  {validMoveFolders.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-1 pt-1 border-t border-slate-200/80 dark:border-slate-700/80">
              {!layer.isGroup && (
                <button
                  type="button"
                  onClick={() => {
                    onDuplicateLayer(layer.id);
                    setOpenMenuId(null);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <CopyPlus className="w-3.5 h-3.5" />
                  Duplicate
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setDraftName(layer.name);
                  setEditingId(layer.id);
                  setOpenMenuId(null);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Rename
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteId(layer.id);
                  setOpenMenuId(null);
                }}
                className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </div>
          </div>
        )}

        {confirmDeleteId === layer.id && (
          <div
            role="alertdialog"
            aria-label="Confirm layer removal"
            className="px-3 py-2.5 bg-rose-500/10 border-b border-rose-500/20 space-y-2 text-xs"
          >
            <p className="text-rose-800 dark:text-rose-200 leading-relaxed">
              Delete <strong className="font-semibold">&ldquo;{layer.name}&rdquo;</strong>?{' '}
              {layer.isGroup && childSiblings.length > 0
                ? `This folder and its ${childSiblings.length} nested ${childSiblings.length === 1 ? 'item' : 'items'} will be removed. Pins stay safely on the default layer.`
                : 'This layer will be removed. Pins inside it stay safely on the default layer.'}
            </p>
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[11px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteLayer(layer.id);
                  setConfirmDeleteId(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        )}

        {layer.isGroup && !layer.collapsed && (
          <div>
            {childSiblings.map((child, childIdx) =>
              renderLayerRow(child, childSiblings, childIdx, depth + 1),
            )}
          </div>
        )}
      </div>
    );
  };

  const rootItems = getSortedSiblings(normalizedLayers, mapId, null);

  return (
    <div className="flex flex-col h-full">
      <div className="px-3 py-2 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
        <span className="tabular-nums">
          {normalizedLayers.filter((l) => !l.isGroup).length} layers · {totalLocationCount} features
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onImportToLayer(activeLayerId)}
            title="Import into active layer"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 font-medium cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            Import
          </button>
          <button
            type="button"
            onClick={() => onExportLayer(activeLayerId)}
            title="Export layer data"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 font-medium cursor-pointer"
          >
            <Download className="w-3 h-3" />
            Export
          </button>
        </div>
      </div>

      <p className="px-3 py-1.5 border-b border-slate-900/5 dark:border-white/5 text-[10px] leading-snug text-slate-500 dark:text-slate-400 shrink-0">
        Drag a layer by its grip to reorder it. Drag the grip in a selected item&apos;s pop-up onto an unlocked layer to move that item.
      </p>

      <div className="flex-1 overflow-y-auto min-h-0">
        <button
          type="button"
          onClick={() => onSelectActiveLayer(null)}
          className={`w-full px-3 py-2 flex items-center gap-2 border-b border-slate-900/5 dark:border-white/5 text-left transition-colors cursor-pointer ${
            activeLayerId === null
              ? 'bg-teal-500/12 dark:bg-teal-400/15'
              : 'hover:bg-slate-900/5 dark:hover:bg-white/5'
          }`}
        >
          <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          <span className="text-[13px] font-medium flex-1 truncate">Default map layer</span>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {unassignedCount}
          </span>
        </button>

        {rootItems.map((item, idx) => renderLayerRow(item, rootItems, idx, 0))}

        {draggingId && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setDropRootActive(true);
              setDropHint(null);
            }}
            onDragLeave={() => setDropRootActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              const sourceId = e.dataTransfer.getData('text/plain') || draggingId;
              if (sourceId) onMoveLayerToParent(sourceId, null, null);
              clearDragState();
            }}
            className={`mx-2 my-2 px-3 py-2 rounded-lg border border-dashed text-center text-[11px] transition-colors ${
              dropRootActive
                ? 'border-teal-600 bg-teal-500/15 text-teal-800 dark:text-teal-200'
                : 'border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400'
            }`}
          >
            Drop here to move to top level (end)
          </div>
        )}

        {rootItems.length === 0 && (
          <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            No custom layers yet. Create layers or folders below to organize markers, routes, and shapes.
          </div>
        )}
      </div>

      <form
        onSubmit={handleAdd}
        className="p-3 border-t border-slate-900/10 dark:border-white/10 space-y-2 shrink-0"
      >
        {!mapId && (
          <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 rounded-lg px-2 py-1">
            Create or select a map first to add layers.
          </p>
        )}
        <div className="flex items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setCreatingGroup(false)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium cursor-pointer ${
              !creatingGroup
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-900/5 dark:hover:bg-white/10'
            }`}
          >
            <Plus className="w-3 h-3" />
            Layer
          </button>
          <button
            type="button"
            onClick={() => setCreatingGroup(true)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium cursor-pointer ${
              creatingGroup
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-900/5 dark:hover:bg-white/10'
            }`}
          >
            <FolderPlus className="w-3 h-3" />
            Folder
          </button>
          {!creatingGroup && groups.length > 0 && (
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              aria-label="Parent folder"
              className="ml-auto rounded-lg border border-slate-300/80 dark:border-slate-600 bg-transparent px-2 py-1 text-[11px] max-w-[125px] truncate"
            >
              <option value="">Top level</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {!creatingGroup && (
            <input
              type="color"
              value={newColor}
              onChange={(e) => setNewColor(e.target.value)}
              aria-label="Layer color"
              className="w-8 h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-transparent cursor-pointer shrink-0"
            />
          )}
          <input
            type="text"
            value={newName}
            disabled={!mapId}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={creatingGroup ? 'Folder name…' : 'New layer name…'}
            className="flex-1 min-w-0 h-8 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-2.5 text-xs focus:outline-none focus:border-teal-600 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!mapId || !newName.trim()}
            className="h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium disabled:opacity-40 cursor-pointer shrink-0"
          >
            Add
          </button>
        </div>
      </form>
    </div>
  );
}
