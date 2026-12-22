import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Columns3,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
} from 'lucide-react';
import {
  CustomFieldDef,
  CustomFieldValues,
  LocationRecord,
  MapLayer,
  PIN_COLOR_PALETTE,
  VectorFeature,
} from '../types/atlas';
import { formatCustomFieldValue } from '../utils/dynamicSchema';
import { ConfirmDialog } from './ConfirmDialog';

interface DataTablePanelProps {
  locations: LocationRecord[];
  vectorFeatures: VectorFeature[];
  layers: MapLayer[];
  featureLayerMap: Record<string, string>;
  featureCustomFields: Record<string, CustomFieldValues>;
  schemaFields: CustomFieldDef[];
  selectedLocationId: string | null;
  selectedVectorId: string | null;
  onSelectLocation: (loc: LocationRecord) => void;
  onSelectVector: (vec: VectorFeature) => void;
  onInlineUpdateLocation: (id: string, patch: Partial<LocationRecord>) => void;
  onInlineUpdateCustomField: (featureId: string, key: string, value: string) => void;
  onBulkMoveLayer: (ids: string[], layerId: string | null) => void;
  onBulkColor: (ids: string[], color: string) => void;
  onBulkDelete: (ids: string[]) => void;
  onExportCsv: () => void;
  onExportGeoJson: () => void;
  onExportXlsx: () => void;
}

type SortKey = 'name' | 'lat' | 'lng' | 'status' | 'updatedAt';

export function DataTablePanel({
  locations,
  vectorFeatures,
  layers,
  featureLayerMap,
  featureCustomFields,
  schemaFields,
  selectedLocationId,
  selectedVectorId,
  onSelectLocation,
  onSelectVector,
  onInlineUpdateLocation,
  onInlineUpdateCustomField,
  onBulkMoveLayer,
  onBulkColor,
  onBulkDelete,
  onExportCsv,
  onExportGeoJson,
  onExportXlsx,
}: DataTablePanelProps) {
  const [search, setSearch] = useState('');
  const [layerFilter, setLayerFilter] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showColumnsMenu, setShowColumnsMenu] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Set<string>>(
    () => new Set(['layer', 'coords', 'status', 'notes']),
  );
  const [editingCell, setEditingCell] = useState<{ id: string; field: string } | null>(null);
  const [draftVal, setDraftVal] = useState('');
  const [rowLimit, setRowLimit] = useState(100);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const nonGroupLayers = layers.filter((l) => !l.isGroup);
  const layerMap = useMemo(
    () => new Map(layers.map((l) => [l.id, l])),
    [layers],
  );

  const filteredLocations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...locations]
      .filter((loc) => {
        const lid = featureLayerMap[loc.id] || '';
        if (layerFilter === 'default' && lid) return false;
        if (layerFilter !== 'all' && layerFilter !== 'default' && lid !== layerFilter) return false;
        if (!q) return true;
        if (loc.name.toLowerCase().includes(q)) return true;
        if (loc.notes.toLowerCase().includes(q)) return true;
        if (loc.status.toLowerCase().includes(q)) return true;
        const cf = featureCustomFields[loc.id];
        if (cf) {
          for (const val of Object.values(cf)) {
            if (val !== null && val !== undefined && String(val).toLowerCase().includes(q)) {
              return true;
            }
          }
        }
        return false;
      })
      .sort((a, b) => {
        const dir = sortAsc ? 1 : -1;
        if (sortKey === 'lat') return (a.lat - b.lat) * dir;
        if (sortKey === 'lng') return (a.lng - b.lng) * dir;
        return String(a[sortKey]).localeCompare(String(b[sortKey])) * dir;
      });
  }, [locations, search, layerFilter, featureLayerMap, featureCustomFields, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const toggleAll = () => {
    if (selectedIds.size === filteredLocations.length && filteredLocations.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredLocations.map((l) => l.id)));
    }
  };

  const toggleCol = (col: string) => {
    setVisibleCols((prev) => {
      const next = new Set(prev);
      if (next.has(col)) next.delete(col);
      else next.add(col);
      return next;
    });
  };

  const commitEdit = () => {
    if (!editingCell) return;
    const { id, field } = editingCell;
    if (field === 'name') {
      const cleaned = draftVal.trim();
      if (cleaned) onInlineUpdateLocation(id, { name: cleaned });
    } else if (field === 'notes') {
      onInlineUpdateLocation(id, { notes: draftVal });
    } else {
      onInlineUpdateCustomField(id, field, draftVal);
    }
    setEditingCell(null);
  };

  const selectedArray = Array.from(selectedIds);
  const customColFields = schemaFields.filter((f) => !f.hidden);

  return (
    <div className="flex flex-col h-full text-xs">
      <div className="px-3 py-2 border-b border-slate-900/10 dark:border-white/10 flex flex-wrap items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-[140px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter records…"
            className="w-full h-7 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 pl-8 pr-2.5 text-xs focus:outline-none focus:border-teal-600"
          />
        </div>

        <select
          value={layerFilter}
          onChange={(e) => setLayerFilter(e.target.value)}
          aria-label="Filter by layer"
          className="h-7 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 px-2 text-[11px]"
        >
          <option value="all">All layers ({locations.length})</option>
          <option value="default">Default layer</option>
          {nonGroupLayers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowColumnsMenu((v) => !v)}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-slate-300/80 dark:border-slate-600 text-[11px] font-medium hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Columns3 className="w-3.5 h-3.5" />
            Columns
          </button>
          {showColumnsMenu && (
            <div className="fa-glass-window absolute right-0 mt-1 w-44 rounded-xl p-2 z-[560] space-y-1">
              {[
                { key: 'layer', label: 'Layer' },
                { key: 'coords', label: 'Coordinates' },
                { key: 'status', label: 'Status' },
                { key: 'notes', label: 'Notes' },
                ...customColFields.map((f) => ({ key: `cf:${f.key}`, label: f.label })),
              ].map((c) => (
                <label key={c.key} className="flex items-center gap-2 text-[11px] cursor-pointer py-0.5">
                  <input
                    type="checkbox"
                    checked={visibleCols.has(c.key)}
                    onChange={() => toggleCol(c.key)}
                    className="accent-teal-600"
                  />
                  <span className="truncate">{c.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 ml-auto">
          <button
            type="button"
            onClick={onExportCsv}
            title="Export CSV"
            className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-slate-300/80 dark:border-slate-600 text-[11px] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            CSV
          </button>
          <button
            type="button"
            onClick={onExportGeoJson}
            title="Export GeoJSON"
            className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-slate-300/80 dark:border-slate-600 text-[11px] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            GeoJSON
          </button>
          <button
            type="button"
            onClick={onExportXlsx}
            title="Export Excel XLSX"
            className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-slate-300/80 dark:border-slate-600 text-[11px] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <FileSpreadsheet className="w-3 h-3" />
            XLSX
          </button>
        </div>
      </div>

      {selectedArray.length > 0 && (
        <div className="px-3 py-1.5 bg-teal-500/12 dark:bg-teal-400/15 border-b border-teal-500/20 flex flex-wrap items-center gap-2 shrink-0 text-[11px]">
          <span className="font-semibold tabular-nums">{selectedArray.length} selected</span>
          {nonGroupLayers.length > 0 && (
            <select
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                onBulkMoveLayer(
                  selectedArray,
                  e.target.value === '__default__' ? null : e.target.value,
                );
                e.target.value = '';
              }}
              className="h-6 rounded border border-teal-600/40 bg-white/80 dark:bg-slate-900/70 px-1.5"
            >
              <option value="">Move to layer…</option>
              <option value="__default__">Default map layer</option>
              {nonGroupLayers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
          <div className="flex items-center gap-1">
            {PIN_COLOR_PALETTE.slice(0, 6).map((c) => (
              <button
                key={c.hex}
                type="button"
                title={`Color ${c.name}`}
                onClick={() => onBulkColor(selectedArray, c.hex)}
                className="w-4 h-4 rounded-full border border-white/80 cursor-pointer"
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => setConfirmBulkDelete(true)}
            className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-600 text-white font-medium cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            Delete
          </button>
        </div>
      )}

      <ConfirmDialog
        open={confirmBulkDelete}
        title={`Move ${selectedArray.length} ${selectedArray.length === 1 ? 'location' : 'locations'} to Trash?`}
        message={`The selected ${selectedArray.length === 1 ? 'location' : 'locations'} will be removed from the map. You can restore them later from Trash.`}
        confirmLabel="Move to Trash"
        tone="warning"
        onCancel={() => setConfirmBulkDelete(false)}
        onConfirm={() => {
          onBulkDelete(selectedArray);
          setSelectedIds(new Set());
          setConfirmBulkDelete(false);
        }}
      />

      <div className="flex-1 overflow-auto min-h-0">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 bg-slate-100/90 dark:bg-slate-900/90 backdrop-blur-sm z-10 text-[11px] font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-900/10 dark:border-white/10">
            <tr>
              <th className="py-2 px-2.5 w-8">
                <input
                  type="checkbox"
                  checked={
                    filteredLocations.length > 0 &&
                    selectedIds.size === filteredLocations.length
                  }
                  onChange={toggleAll}
                  aria-label="Select all rows"
                  className="accent-teal-600"
                />
              </th>
              <th className="py-2 px-2.5 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => toggleSort('name')}
                  className="inline-flex items-center gap-1 cursor-pointer"
                >
                  Name <ArrowUpDown className="w-3 h-3 opacity-60" />
                </button>
              </th>
              {visibleCols.has('layer') && <th className="py-2 px-2.5 whitespace-nowrap">Layer</th>}
              {visibleCols.has('coords') && (
                <th className="py-2 px-2.5 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('lat')}
                    className="inline-flex items-center gap-1 cursor-pointer"
                  >
                    Coordinates <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
              )}
              {visibleCols.has('status') && (
                <th className="py-2 px-2.5 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('status')}
                    className="inline-flex items-center gap-1 cursor-pointer"
                  >
                    Status <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
              )}
              {visibleCols.has('notes') && <th className="py-2 px-2.5 whitespace-nowrap">Notes</th>}
              {customColFields
                .filter((f) => visibleCols.has(`cf:${f.key}`))
                .map((f) => (
                  <th key={f.key} className="py-2 px-2.5 whitespace-nowrap">
                    {f.label}
                  </th>
                ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900/5 dark:divide-white/5">
            {filteredLocations.slice(0, rowLimit).map((loc) => {
              const selected = loc.id === selectedLocationId;
              const lid = featureLayerMap[loc.id];
              const layerName = lid ? layerMap.get(lid)?.name || '—' : 'Default';
              const cf = featureCustomFields[loc.id] || {};
              return (
                <tr
                  key={loc.id}
                  onClick={() => onSelectLocation(loc)}
                  className={`transition-colors cursor-pointer ${
                    selected
                      ? 'bg-teal-500/15 dark:bg-teal-400/18'
                      : 'hover:bg-slate-900/5 dark:hover:bg-white/5'
                  }`}
                >
                  <td
                    className="py-1.5 px-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(loc.id)}
                      onChange={() => {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(loc.id)) next.delete(loc.id);
                          else next.add(loc.id);
                          return next;
                        });
                      }}
                      aria-label={`Select ${loc.name}`}
                      className="accent-teal-600"
                    />
                  </td>
                  <td
                    className="py-1.5 px-2.5 font-medium max-w-[200px]"
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingCell({ id: loc.id, field: 'name' });
                      setDraftVal(loc.name);
                    }}
                  >
                    {editingCell?.id === loc.id && editingCell.field === 'name' ? (
                      <input
                        autoFocus
                        type="text"
                        value={draftVal}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setDraftVal(e.target.value)}
                        onBlur={commitEdit}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitEdit();
                          if (e.key === 'Escape') setEditingCell(null);
                        }}
                        className="w-full rounded border border-teal-500 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-xs focus:outline-none"
                      />
                    ) : (
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: loc.color }}
                        />
                        <span className="truncate">{loc.name}</span>
                      </div>
                    )}
                  </td>
                  {visibleCols.has('layer') && (
                    <td className="py-1.5 px-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {layerName}
                    </td>
                  )}
                  {visibleCols.has('coords') && (
                    <td className="py-1.5 px-2.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                    </td>
                  )}
                  {visibleCols.has('status') && (
                    <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {loc.status}
                    </td>
                  )}
                  {visibleCols.has('notes') && (
                    <td
                      className="py-1.5 px-2.5 text-slate-500 dark:text-slate-400 max-w-[220px] truncate"
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setEditingCell({ id: loc.id, field: 'notes' });
                        setDraftVal(loc.notes);
                      }}
                    >
                      {editingCell?.id === loc.id && editingCell.field === 'notes' ? (
                        <input
                          autoFocus
                          type="text"
                          value={draftVal}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setDraftVal(e.target.value)}
                          onBlur={commitEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitEdit();
                            if (e.key === 'Escape') setEditingCell(null);
                          }}
                          className="w-full rounded border border-teal-500 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-xs focus:outline-none"
                        />
                      ) : (
                        loc.notes || '—'
                      )}
                    </td>
                  )}
                  {customColFields
                    .filter((f) => visibleCols.has(`cf:${f.key}`))
                    .map((f) => (
                      <td
                        key={f.key}
                        className="py-1.5 px-2.5 max-w-[160px] truncate"
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setEditingCell({ id: loc.id, field: f.key });
                          setDraftVal(cf[f.key] !== null && cf[f.key] !== undefined ? String(cf[f.key]) : '');
                        }}
                      >
                        {editingCell?.id === loc.id && editingCell.field === f.key ? (
                          <input
                            autoFocus
                            type="text"
                            value={draftVal}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setDraftVal(e.target.value)}
                            onBlur={commitEdit}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitEdit();
                              if (e.key === 'Escape') setEditingCell(null);
                            }}
                            className="w-full rounded border border-teal-500 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-xs focus:outline-none"
                          />
                        ) : (
                          formatCustomFieldValue(f, cf[f.key])
                        )}
                      </td>
                    ))}
                </tr>
              );
            })}

            {vectorFeatures.map((vec) => (
              <tr
                key={vec.id}
                onClick={() => onSelectVector(vec)}
                className={`transition-colors cursor-pointer ${
                  vec.id === selectedVectorId
                    ? 'bg-teal-500/15 dark:bg-teal-400/18'
                    : 'hover:bg-slate-900/5 dark:hover:bg-white/5'
                }`}
              >
                <td className="py-1.5 px-2.5" />
                <td className="py-1.5 px-2.5 font-medium">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: vec.color }}
                    />
                    <span className="truncate">{vec.name}</span>
                  </div>
                </td>
                {visibleCols.has('layer') && (
                  <td className="py-1.5 px-2.5 text-slate-500 dark:text-slate-400">
                    {vec.layerId ? layerMap.get(vec.layerId)?.name || '—' : 'Default'}
                  </td>
                )}
                {visibleCols.has('coords') && (
                  <td className="py-1.5 px-2.5 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                    {vec.type} · {vec.coordinates.length} pts
                  </td>
                )}
                {visibleCols.has('status') && (
                  <td className="py-1.5 px-2.5 text-slate-500 dark:text-slate-400">Shape</td>
                )}
                {visibleCols.has('notes') && (
                  <td className="py-1.5 px-2.5 text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                    {vec.notes || '—'}
                  </td>
                )}
                {customColFields
                  .filter((f) => visibleCols.has(`cf:${f.key}`))
                  .map((f) => (
                    <td key={f.key} className="py-1.5 px-2.5">
                      —
                    </td>
                  ))}
              </tr>
            ))}
          </tbody>
        </table>

        {filteredLocations.length > rowLimit && (
          <div className="px-3 py-2 border-t border-slate-900/10 dark:border-white/10 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-900/60">
            <span>
              Showing {Math.min(rowLimit, filteredLocations.length)} of {filteredLocations.length} records
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setRowLimit((n) => n + 100)}
                className="font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Show 100 more
              </button>
              <button
                type="button"
                onClick={() => setRowLimit(filteredLocations.length)}
                className="font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
              >
                Show all
              </button>
            </div>
          </div>
        )}

        {filteredLocations.length === 0 && vectorFeatures.length === 0 && (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching records. Double-click any cell to edit inline once records exist.
          </div>
        )}
      </div>
    </div>
  );
}
