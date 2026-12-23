import { useState } from 'react';
import {
  Cloud,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CategoryDefinition,
  DEFAULT_CATEGORIES,
  FIELD_LIMITS,
  MapRecord,
  PIN_COLOR_PALETTE,
} from '../types/atlas';
import { generateSafeId } from '../lib/storage';
import { CategoryIcon } from './CategoryIcon';
import { PWAInstallButton } from './PWAInstallButton';

/* ---------------- MAP CREATE / RENAME MODAL ---------------- */
export function MapFormModal({
  existingMap,
  categories,
  onSubmit,
  onDeleteToTrash,
  onClose,
}: {
  existingMap: MapRecord | null;
  categories: CategoryDefinition[];
  onSubmit: (data: {
    name: string;
    description: string;
    projectTeam: string;
    defaultCategoryId: string;
  }) => Promise<void>;
  onDeleteToTrash?: (map: MapRecord) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(existingMap?.name || '');
  const [description, setDescription] = useState(existingMap?.description || '');
  const [projectTeam, setProjectTeam] = useState(existingMap?.projectTeam || 'General');
  const [defaultCategoryId, setDefaultCategoryId] = useState(
    existingMap?.defaultCategoryId || categories[0]?.id || 'general',
  );
  const [saving, setSaving] = useState(false);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    if (!name.trim()) {
      setError('Map title is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        name: name.trim().slice(0, FIELD_LIMITS.NAME_MAX),
        description: description.trim().slice(0, FIELD_LIMITS.DESCRIPTION_MAX),
        projectTeam: projectTeam.trim().slice(0, FIELD_LIMITS.ADMIN_FIELD_MAX) || 'General',
        defaultCategoryId,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save map.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="map-form-title"
      className="fixed inset-0 z-[1000] bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="fa-glass-window w-full max-w-md rounded-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        <div className="px-5 py-3.5 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between">
          <h2 id="map-form-title" className="text-sm font-semibold">
            {existingMap ? 'Map settings' : 'Create new map'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close map dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3.5 text-xs">
          {error && (
            <div role="alert" className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="map-name-input" className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Map name
            </label>
            <input
              id="map-name-input"
              type="text"
              maxLength={FIELD_LIMITS.NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter map title…"
              className="w-full px-3 py-2 text-sm border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 rounded-xl focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label htmlFor="map-group-input" className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Group or folder label
            </label>
            <input
              id="map-group-input"
              type="text"
              maxLength={FIELD_LIMITS.ADMIN_FIELD_MAX}
              value={projectTeam}
              onChange={(e) => setProjectTeam(e.target.value)}
              placeholder="e.g. General, Personal, Work…"
              className="w-full px-3 py-2 text-xs border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 rounded-xl focus:outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label htmlFor="map-default-cat" className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Default pin style
            </label>
            <select
              id="map-default-cat"
              value={defaultCategoryId}
              onChange={(e) => setDefaultCategoryId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 rounded-xl focus:outline-none focus:border-teal-600"
            >
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="map-desc-input" className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Description (optional)
            </label>
            <textarea
              id="map-desc-input"
              rows={2}
              maxLength={FIELD_LIMITS.DESCRIPTION_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional notes about this map…"
              className="w-full px-3 py-2 text-xs border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 rounded-xl focus:outline-none focus:border-teal-600"
            />
          </div>
        </div>

        {confirmTrash && existingMap && onDeleteToTrash && (
          <div
            role="alertdialog"
            aria-label="Confirm moving map to Trash"
            className="mx-5 mb-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 space-y-2.5"
          >
            <p className="text-xs text-rose-900 dark:text-rose-200 leading-relaxed">
              Move <strong className="font-semibold">&ldquo;{existingMap.name}&rdquo;</strong> to
              Trash? The map and its pins will be hidden from your workspace, and you can restore
              them later from Trash.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmTrash(false)}
                className="px-2.5 py-1 text-xs font-medium bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await onDeleteToTrash(existingMap);
                    onClose();
                  } finally {
                    setSaving(false);
                  }
                }}
                className="px-2.5 py-1 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {saving ? 'Moving…' : 'Move to Trash'}
              </button>
            </div>
          </div>
        )}

        <div className="px-5 py-3 border-t border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-2">
          <div>
            {existingMap && onDeleteToTrash && !confirmTrash && (
              <button
                type="button"
                onClick={() => setConfirmTrash(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 rounded-xl cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Move to Trash
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium hover:bg-slate-900/5 dark:hover:bg-white/10 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-xl cursor-pointer"
            >
              {saving ? 'Saving…' : existingMap ? 'Save' : 'Create'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- CATEGORIES & LEGEND MODAL ---------------- */
export function CategoriesModal({
  categories,
  onSave,
  onClose,
}: {
  categories: CategoryDefinition[];
  onSave: (next: CategoryDefinition[]) => Promise<void>;
  onClose: () => void;
}) {
  const [items, setItems] = useState<CategoryDefinition[]>(categories);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAdd = () => {
    const trimmed = newName.trim();
    if (!trimmed || items.length >= FIELD_LIMITS.MAX_CATEGORIES) return;
    setItems((prev) => [
      ...prev,
      {
        id: generateSafeId('cat'),
        name: trimmed.slice(0, 80),
        color: PIN_COLOR_PALETTE[prev.length % PIN_COLOR_PALETTE.length].hex,
        icon: 'map-pin',
      },
    ]);
    setNewName('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="categories-title"
      className="fixed inset-0 z-[1000] bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="fa-glass-window w-full max-w-lg max-h-[85vh] rounded-2xl flex flex-col overflow-hidden text-slate-900 dark:text-slate-100">
        <div className="px-5 py-3.5 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between shrink-0">
          <div>
            <h2 id="categories-title" className="text-sm font-semibold">
              Pin presets &amp; colors
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Define reusable labels and default colors.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close categories dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5">
          {items.map((cat) => (
            <div key={cat.id} className="flex items-center gap-2.5">
              <label
                className="relative w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-white cursor-pointer"
                style={{ backgroundColor: cat.color }}
              >
                <CategoryIcon icon={cat.icon} className="w-4 h-4" />
                <input
                  type="color"
                  value={cat.color}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((c) => (c.id === cat.id ? { ...c, color: e.target.value } : c)),
                    )
                  }
                  aria-label={`Color for ${cat.name}`}
                  className="sr-only"
                />
              </label>
              <input
                type="text"
                value={cat.name}
                maxLength={80}
                onChange={(e) =>
                  setItems((prev) =>
                    prev.map((c) => (c.id === cat.id ? { ...c, name: e.target.value } : c)),
                  )
                }
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 rounded-xl"
              />
            </div>
          ))}

          <div className="pt-3 border-t border-slate-900/10 dark:border-white/10 flex items-center gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAdd();
                }
              }}
              placeholder="Add custom label…"
              className="flex-1 px-3 py-2 text-xs border border-slate-300/80 dark:border-slate-600 bg-white/70 dark:bg-slate-900/60 rounded-xl"
            />
            <button
              type="button"
              onClick={handleAdd}
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium border border-slate-300/80 dark:border-slate-600 hover:bg-slate-900/5 dark:hover:bg-white/10 rounded-xl cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setItems(DEFAULT_CATEGORIES)}
            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium hover:bg-slate-900/5 dark:hover:bg-white/10 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSave(items);
                  onClose();
                } finally {
                  setSaving(false);
                }
              }}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-xl cursor-pointer"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- ACCOUNT & WORKSPACE MODAL ---------------- */
export function AccountModal({
  mode,
  userEmail,
  userName,
  isOnline,
  offlineModePref,
  pendingSyncCount,
  driveConnected,
  driveStatus,
  onToggleOfflineMode,
  onSyncNow,
  onConnectDrive,
  onSignInGoogle,
  onSignOut,
  totalLocationsCount = 0,
  totalMapsCount = 0,
  onClearAllLocations,
  onResetWorkspace,
  onOpenPrivacyPolicy,
  isSuperAdmin = false,
  onOpenAdminDashboard,
  onClose,
}: {
  mode: 'local' | 'cloud';
  userEmail: string | null;
  userName: string | null;
  isOnline: boolean;
  offlineModePref: boolean;
  pendingSyncCount: number;
  driveConnected: boolean;
  driveStatus?: import('../utils/driveStatus').DriveStatusSnapshot;
  onToggleOfflineMode: (offline: boolean) => void;
  onSyncNow: () => Promise<void>;
  onConnectDrive: () => Promise<void>;
  onSignInGoogle: () => void;
  onSignOut: () => void;
  totalLocationsCount?: number;
  totalMapsCount?: number;
  onClearAllLocations?: () => void;
  onResetWorkspace?: () => void;
  onOpenPrivacyPolicy?: () => void;
  isSuperAdmin?: boolean;
  onOpenAdminDashboard?: () => void;
  onClose: () => void;
}) {
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [driveConnectError, setDriveConnectError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const effectivelyOffline = !isOnline || offlineModePref;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
      className="fixed inset-0 z-[1000] bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="fa-glass-window w-full max-w-sm max-h-[90vh] flex flex-col rounded-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        <div className="px-5 py-3.5 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between shrink-0">
          <h2 id="account-modal-title" className="text-sm font-semibold">
            Account &amp; sync
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4 text-xs overflow-y-auto atlas-scroll">
          {mode === 'cloud' ? (
            <div className="space-y-0.5">
              <div className="text-sm font-semibold">{userName || 'Signed-in user'}</div>
              <div className="text-slate-500 dark:text-slate-400">{userEmail}</div>
              <div className="pt-1.5 text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5" />
                Cloud sync active
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="text-sm font-semibold">Local workspace</div>
              <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                Stored in this browser. Sign in with Google to sync privately across devices.
              </p>
            </div>
          )}

          <div className="pt-3 border-t border-slate-900/10 dark:border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Connection mode</span>
              <span
                className={`text-[11px] font-medium inline-flex items-center gap-1 ${
                  effectivelyOffline
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {effectivelyOffline ? (
                  <>
                    <WifiOff className="w-3 h-3" />
                    {isOnline ? 'Offline mode' : 'No internet'}
                  </>
                ) : (
                  <>
                    <Wifi className="w-3 h-3" />
                    Online
                  </>
                )}
              </span>
            </div>

            <div className="grid grid-cols-2 p-0.5 bg-slate-900/6 dark:bg-white/10 rounded-xl">
              <button
                type="button"
                onClick={() => onToggleOfflineMode(false)}
                className={`py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  !offlineModePref
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Online
              </button>
              <button
                type="button"
                onClick={() => onToggleOfflineMode(true)}
                className={`py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  offlineModePref
                    ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Work offline
              </button>
            </div>

            {mode === 'cloud' && pendingSyncCount > 0 && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300">
                <span className="font-medium tabular-nums">
                  {pendingSyncCount} pending {pendingSyncCount === 1 ? 'change' : 'changes'}
                </span>
                <button
                  type="button"
                  disabled={!isOnline || offlineModePref || syncing}
                  onClick={async () => {
                    setSyncing(true);
                    try {
                      await onSyncNow();
                    } finally {
                      setSyncing(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                  Sync
                </button>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-900/10 dark:border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Google Drive</span>
              <span
                className={`text-[11px] font-medium ${
                  driveStatus?.status === 'connected'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : driveStatus?.status === 'expiring_soon'
                      ? 'text-amber-600 dark:text-amber-400'
                      : driveStatus?.status === 'expired'
                        ? 'text-rose-600 dark:text-rose-400'
                        : driveConnected
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {driveStatus?.label || (driveConnected ? 'Connected' : 'Not connected')}
              </span>
            </div>
            {driveStatus && driveStatus.status !== 'connected' && (
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                {driveStatus.detail}
              </p>
            )}
            {driveConnectError && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 leading-snug" role="alert">
                {driveConnectError}
              </p>
            )}
            <button
              type="button"
              disabled={!isOnline || connectingDrive}
              onClick={async () => {
                setConnectingDrive(true);
                setDriveConnectError(null);
                try {
                  await onConnectDrive();
                } catch (err) {
                  setDriveConnectError(
                    err instanceof Error
                      ? err.message
                      : 'Could not connect Google Drive. Please allow pop-ups and try again.',
                  );
                } finally {
                  setConnectingDrive(false);
                }
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 font-medium border border-slate-300/80 dark:border-slate-600 hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-50 rounded-xl cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              {connectingDrive
                ? 'Connecting…'
                : driveStatus?.status === 'expired'
                  ? 'Reconnect Google Drive'
                  : driveStatus?.status === 'expiring_soon'
                    ? 'Refresh Drive connection'
                    : driveConnected
                      ? 'Reconnect Google Drive'
                      : 'Connect Google Drive'}
            </button>
          </div>

          <PWAInstallButton />

          {(onClearAllLocations || onResetWorkspace) && (
            <div className="pt-3 border-t border-slate-900/10 dark:border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Workspace data</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {totalMapsCount} {totalMapsCount === 1 ? 'map' : 'maps'} · {totalLocationsCount}{' '}
                  {totalLocationsCount === 1 ? 'pin' : 'pins'}
                </span>
              </div>
              {onClearAllLocations && (
                <button
                  type="button"
                  disabled={totalLocationsCount === 0}
                  onClick={() => {
                    onClose();
                    onClearAllLocations();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 font-medium text-rose-700 dark:text-rose-400 border border-rose-300/80 dark:border-rose-800/80 hover:bg-rose-500/10 disabled:opacity-45 rounded-xl cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear all pin locations
                </button>
              )}
              {onResetWorkspace && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onResetWorkspace();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-500/10 rounded-xl cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset website to brand new
                </button>
              )}
            </div>
          )}

          {(isSuperAdmin && onOpenAdminDashboard) || onOpenPrivacyPolicy ? (
            <div className="pt-3 border-t border-slate-900/10 dark:border-white/10 space-y-1.5">
              {isSuperAdmin && onOpenAdminDashboard && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAdminDashboard();
                  }}
                  className="w-full px-3.5 py-2 text-xs font-semibold text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  Open Super Admin Console
                </button>
              )}
              {onOpenPrivacyPolicy && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPrivacyPolicy();
                  }}
                  className="w-full px-3.5 py-2 text-xs font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-500/10 rounded-xl cursor-pointer"
                >
                  Privacy Policy &amp; Platform Governance
                </button>
              )}
            </div>
          ) : null}

          <div className="pt-3 border-t border-slate-900/10 dark:border-white/10 space-y-2">
            {mode === 'local' ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSignInGoogle();
                }}
                className="w-full px-4 py-2.5 font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl cursor-pointer"
              >
                Sign in with Google
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSignOut();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 rounded-xl cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
