import { useState } from 'react';
import { AlertTriangle, RotateCcw, Trash2, X } from 'lucide-react';
import { LocationRecord, MapRecord } from '../types/atlas';
import { formatCoord } from '../utils/geoParsers';

interface TrashModalProps {
  maps: MapRecord[];
  locations: LocationRecord[];
  onRestoreMap: (map: MapRecord) => Promise<void>;
  onRestoreLocation: (loc: LocationRecord) => Promise<void>;
  onDeleteMapPermanently: (map: MapRecord) => Promise<void>;
  onDeleteLocationPermanently: (loc: LocationRecord) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
  onClose: () => void;
}

type ConfirmTarget =
  | { kind: 'map'; item: MapRecord; linkedPinCount: number }
  | { kind: 'location'; item: LocationRecord }
  | { kind: 'empty_all'; mapCount: number; locationCount: number };

export function TrashModal({
  maps,
  locations,
  onRestoreMap,
  onRestoreLocation,
  onDeleteMapPermanently,
  onDeleteLocationPermanently,
  onEmptyTrash,
  onClose,
}: TrashModalProps) {
  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const trashedMaps = maps.filter((m) => Boolean(m.deletedAt));
  const trashedMapIds = new Set(trashedMaps.map((m) => m.id));
  // Show individually trashed pins (not hidden inside a trashed parent map)
  const trashedLocations = locations.filter(
    (l) => Boolean(l.deletedAt) && !l.deletedWithMapId,
  );
  // Count every pin that will be permanently removed when emptying trash
  const totalLocationsToRemove = locations.filter(
    (l) => Boolean(l.deletedAt) || trashedMapIds.has(l.mapId),
  ).length;
  const hasItems = trashedMaps.length > 0 || trashedLocations.length > 0;
  const mapById = new Map(maps.map((m) => [m.id, m]));

  const handleConfirmDelete = async () => {
    if (!confirmTarget) return;
    const lockKey = confirmTarget.kind === 'empty_all' ? '__empty_all__' : confirmTarget.item.id;
    setBusyId(lockKey);
    try {
      if (confirmTarget.kind === 'empty_all') {
        await onEmptyTrash();
      } else if (confirmTarget.kind === 'map') {
        await onDeleteMapPermanently(confirmTarget.item);
      } else {
        await onDeleteLocationPermanently(confirmTarget.item);
      }
      setConfirmTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trash-modal-title"
      className="fixed inset-0 z-[1000] bg-slate-950/55 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[88vh] bg-white rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 id="trash-modal-title" className="text-base font-semibold text-slate-900">
              Trash &amp; recovery
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Restore deleted maps or pins anytime. Permanent deletion requires confirmation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Trash"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto atlas-scroll px-6 py-5 space-y-6">
          {confirmTarget && (
            <div
              role="alertdialog"
              aria-label="Confirm permanent deletion"
              className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-3"
            >
              <div className="flex items-start gap-2.5 text-red-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  {confirmTarget.kind === 'empty_all' ? (
                    <>
                      <strong className="font-semibold">
                        Empty trash permanently?
                      </strong>{' '}
                      This will permanently delete{' '}
                      {confirmTarget.mapCount > 0 && (
                        <>
                          {confirmTarget.mapCount}{' '}
                          {confirmTarget.mapCount === 1 ? 'map' : 'maps'}
                          {confirmTarget.locationCount > 0 ? ' and ' : ''}
                        </>
                      )}
                      {confirmTarget.locationCount > 0 && (
                        <>
                          {confirmTarget.locationCount}{' '}
                          {confirmTarget.locationCount === 1 ? 'location' : 'locations'}
                        </>
                      )}
                      , along with any attached photos. This action cannot be undone.
                    </>
                  ) : (
                    <>
                      <strong className="font-semibold">
                        Permanently delete &ldquo;{confirmTarget.item.name}&rdquo;?
                      </strong>{' '}
                      {confirmTarget.kind === 'map'
                        ? `This will permanently remove the map and ${confirmTarget.linkedPinCount} associated pins and photos. This cannot be undone.`
                        : 'This pin and any attached photos will be removed permanently and cannot be undone.'}
                    </>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => setConfirmTarget(null)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={handleConfirmDelete}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {confirmTarget.kind === 'empty_all'
                    ? busyId === '__empty_all__'
                      ? 'Emptying…'
                      : 'Empty trash permanently'
                    : 'Delete permanently'}
                </button>
              </div>
            </div>
          )}

          {trashedMaps.length === 0 && trashedLocations.length === 0 ? (
            <div className="py-12 text-center">
              <Trash2 className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
              <p className="text-sm font-medium text-slate-800">Trash is empty</p>
              <p className="text-xs text-slate-500 mt-1">
                Deleted maps and locations appear here so you can restore them safely.
              </p>
            </div>
          ) : (
            <>
              {trashedMaps.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-700 mb-2.5">
                    Deleted maps ({trashedMaps.length})
                  </h3>
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                    {trashedMaps.map((m) => {
                      const pinCount = locations.filter((l) => l.mapId === m.id).length;
                      return (
                        <li
                          key={m.id}
                          className="p-3.5 bg-white flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 truncate">
                              {m.name}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {pinCount} {pinCount === 1 ? 'pin' : 'pins'} · Deleted{' '}
                              {m.deletedAt ? new Date(m.deletedAt).toLocaleDateString() : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={busyId === m.id}
                              onClick={async () => {
                                setBusyId(m.id);
                                try {
                                  await onRestoreMap(m);
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-atlas-700 bg-atlas-50 hover:bg-atlas-100 rounded-lg transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Restore map
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmTarget({
                                  kind: 'map',
                                  item: m,
                                  linkedPinCount: pinCount,
                                })
                              }
                              aria-label={`Permanently delete map ${m.name}`}
                              className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {trashedLocations.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-700 mb-2.5">
                    Deleted locations ({trashedLocations.length})
                  </h3>
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                    {trashedLocations.map((loc) => {
                      const parentMap = mapById.get(loc.mapId);
                      const parentTrashed = Boolean(parentMap?.deletedAt);
                      return (
                        <li
                          key={loc.id}
                          className="p-3.5 bg-white flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 truncate">
                              {loc.name}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {parentMap?.name || 'Unknown map'} ·{' '}
                              <span className="font-mono tabular-nums">
                                {formatCoord(loc.lat)}, {formatCoord(loc.lng)}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={busyId === loc.id || parentTrashed}
                              title={
                                parentTrashed
                                  ? 'Restore the parent map first'
                                  : 'Restore location'
                              }
                              onClick={async () => {
                                setBusyId(loc.id);
                                try {
                                  await onRestoreLocation(loc);
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-atlas-700 bg-atlas-50 hover:bg-atlas-100 disabled:opacity-45 rounded-lg transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Restore
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmTarget({ kind: 'location', item: loc })
                              }
                              aria-label={`Permanently delete location ${loc.name}`}
                              className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div>
            {hasItems && (
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() =>
                  setConfirmTarget({
                    kind: 'empty_all',
                    mapCount: trashedMaps.length,
                    locationCount: totalLocationsToRemove,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 border border-red-200 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Empty trash
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
