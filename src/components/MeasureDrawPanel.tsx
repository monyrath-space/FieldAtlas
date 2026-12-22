import {
  Check,
  Circle,
  MapPin,
  MousePointer2,
  Move,
  Pentagon,
  Ruler,
  Spline,
  SquareDashedMousePointer,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  InteractionToolMode,
  MeasurementUnit,
} from '../types/atlas';
import {
  computeCircleAreaSqMeters,
  computePolygonAreaSqMeters,
  computePolygonPerimeterMeters,
  computePolylineLengthMeters,
  formatArea,
  formatDistance,
  haversineDistanceMeters,
} from '../utils/geometryMath';

interface MeasureDrawPanelProps {
  toolMode: InteractionToolMode;
  onChangeToolMode: (mode: InteractionToolMode) => void;
  unit: MeasurementUnit;
  onChangeUnit: (unit: MeasurementUnit) => void;
  draftCoords: [number, number][];
  draftColor: string;
  onChangeDraftColor: (color: string) => void;
  draftName: string;
  onChangeDraftName: (name: string) => void;
  onUndoPoint: () => void;
  onClearDraft: () => void;
  onCommitDraft: () => void;
}

const TOOLS: { id: InteractionToolMode; label: string; icon: typeof MousePointer2; hint: string }[] = [
  { id: 'select', label: 'Select', icon: MousePointer2, hint: 'Click features to inspect' },
  { id: 'edit_mode', label: 'Edit', icon: Move, hint: 'Drag markers & vertices to move' },
  { id: 'drop_pin', label: 'Pin', icon: MapPin, hint: 'Click map to place a marker' },
  { id: 'draw_line', label: 'Line / Route', icon: Spline, hint: 'Click points, then Save' },
  { id: 'draw_polygon', label: 'Polygon', icon: Pentagon, hint: 'Click 3+ corners, then Save' },
  { id: 'draw_circle', label: 'Circle', icon: Circle, hint: 'Click center, then edge point' },
  { id: 'measure_distance', label: 'Distance', icon: Ruler, hint: 'Measure path length' },
  { id: 'measure_area', label: 'Area', icon: SquareDashedMousePointer, hint: 'Measure polygon area' },
];

export function MeasureDrawPanel({
  toolMode,
  onChangeToolMode,
  unit,
  onChangeUnit,
  draftCoords,
  draftColor,
  onChangeDraftColor,
  draftName,
  onChangeDraftName,
  onUndoPoint,
  onClearDraft,
  onCommitDraft,
}: MeasureDrawPanelProps) {
  const isDrawing =
    toolMode === 'draw_line' ||
    toolMode === 'draw_polygon' ||
    toolMode === 'draw_circle';
  const isMeasuring =
    toolMode === 'measure_distance' || toolMode === 'measure_area';

  const distance = computePolylineLengthMeters(draftCoords);
  const perimeter = computePolygonPerimeterMeters(draftCoords);
  const area =
    toolMode === 'draw_circle' && draftCoords.length >= 2
      ? computeCircleAreaSqMeters(
          haversineDistanceMeters(
            draftCoords[0][0],
            draftCoords[0][1],
            draftCoords[1][0],
            draftCoords[1][1],
          ),
        )
      : computePolygonAreaSqMeters(draftCoords);
  const circleRadius =
    toolMode === 'draw_circle' && draftCoords.length >= 2
      ? haversineDistanceMeters(
          draftCoords[0][0],
          draftCoords[0][1],
          draftCoords[1][0],
          draftCoords[1][1],
        )
      : 0;

  const canSave =
    (toolMode === 'draw_line' && draftCoords.length >= 2) ||
    (toolMode === 'draw_polygon' && draftCoords.length >= 3) ||
    (toolMode === 'draw_circle' && draftCoords.length >= 2);

  return (
    <div className="p-3.5 space-y-4 text-xs">
      <div className="grid grid-cols-2 gap-1.5">
        {TOOLS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onChangeToolMode(id)}
            className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left font-medium transition-colors cursor-pointer ${
              toolMode === id
                ? 'border-teal-600 bg-teal-700 text-white'
                : 'border-slate-300/70 dark:border-slate-700 hover:bg-slate-900/5 dark:hover:bg-white/10'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {TOOLS.find((t) => t.id === toolMode)?.hint}
      </p>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-900/10 dark:border-white/10">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Units</span>
        <div className="flex rounded-lg border border-slate-300/80 dark:border-slate-600 overflow-hidden">
          {(['metric', 'imperial'] as MeasurementUnit[]).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => onChangeUnit(u)}
              className={`px-2.5 py-1 text-[11px] font-medium capitalize cursor-pointer ${
                unit === u
                  ? 'bg-teal-700 text-white'
                  : 'hover:bg-slate-900/5 dark:hover:bg-white/10'
              }`}
            >
              {u}
            </button>
          ))}
        </div>
      </div>

      {(isDrawing || isMeasuring) && (
        <div className="p-3 rounded-xl bg-slate-900/4 dark:bg-white/5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold">Live readout</span>
            <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
              {draftCoords.length} point{draftCoords.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
            {(toolMode === 'draw_line' || toolMode === 'measure_distance') && (
              <div>
                <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Length</p>
                <p className="text-sm font-semibold">{formatDistance(distance, unit)}</p>
              </div>
            )}
            {(toolMode === 'draw_polygon' || toolMode === 'measure_area') && (
              <>
                <div>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Area</p>
                  <p className="text-sm font-semibold">{formatArea(area, unit)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Perimeter</p>
                  <p className="text-sm font-semibold">{formatDistance(perimeter, unit)}</p>
                </div>
              </>
            )}
            {toolMode === 'draw_circle' && (
              <>
                <div>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Radius</p>
                  <p className="text-sm font-semibold">{formatDistance(circleRadius, unit)}</p>
                </div>
                <div>
                  <p className="text-[10px] font-sans text-slate-500 dark:text-slate-400">Area</p>
                  <p className="text-sm font-semibold">{formatArea(area, unit)}</p>
                </div>
              </>
            )}
          </div>

          {isDrawing && (
            <div className="flex items-center gap-1.5 pt-1">
              <input
                type="color"
                value={draftColor}
                onChange={(e) => onChangeDraftColor(e.target.value)}
                aria-label="Shape color"
                className="w-7 h-7 rounded border border-slate-300 dark:border-slate-600 bg-transparent cursor-pointer shrink-0"
              />
              <input
                type="text"
                value={draftName}
                onChange={(e) => onChangeDraftName(e.target.value)}
                placeholder="Shape name (optional)…"
                className="flex-1 min-w-0 h-7 rounded-lg border border-slate-300/80 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-2 text-xs"
              />
            </div>
          )}

          <div className="flex items-center gap-1.5 pt-1">
            <button
              type="button"
              disabled={draftCoords.length === 0}
              onClick={onUndoPoint}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-300/80 dark:border-slate-600 text-[11px] hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-40 cursor-pointer"
            >
              <Undo2 className="w-3 h-3" />
              Undo
            </button>
            <button
              type="button"
              disabled={draftCoords.length === 0}
              onClick={onClearDraft}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-300/80 dark:border-slate-600 text-[11px] hover:bg-rose-500/10 hover:text-rose-600 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
            {isDrawing && (
              <button
                type="button"
                disabled={!canSave}
                onClick={onCommitDraft}
                className="ml-auto inline-flex items-center gap-1 h-7 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-medium disabled:opacity-40 cursor-pointer"
              >
                <Check className="w-3 h-3" />
                Save
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
