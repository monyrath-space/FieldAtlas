import { FormEvent, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  CategoryDefinition,
  CustomFieldValues,
  LocationRecord,
  MapRecord,
} from '../types/atlas';
import {
  buildShareUrl,
  deleteSharedMap,
  getOwnedShareForMap,
  publishOrUpdateSharedMap,
  SharedMapSummary,
  SharedMapVisibility,
} from '../lib/sharing';
import { ConfirmDialog } from './ConfirmDialog';

interface ShareMapModalProps {
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  map: MapRecord;
  locations: LocationRecord[];
  categories: CategoryDefinition[];
  featureCustomFields: Record<string, CustomFieldValues>;
  onClose: () => void;
  onStatusToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function ShareMapModal({
  ownerId,
  ownerName,
  ownerEmail,
  map,
  locations,
  categories,
  featureCustomFields,
  onClose,
  onStatusToast,
}: ShareMapModalProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [existingShare, setExistingShare] = useState<SharedMapSummary | null>(null);
  const [visibility, setVisibility] = useState<SharedMapVisibility>('restricted');
  const [viewerEmails, setViewerEmails] = useState<string[]>([]);
  const [emailDraft, setEmailDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmStopSharing, setConfirmStopSharing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getOwnedShareForMap(ownerId, map.id)
      .then((found) => {
        if (cancelled) return;
        if (found) {
          setExistingShare(found);
          setVisibility(found.visibility);
          setViewerEmails(found.viewerEmails);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Could not load sharing settings.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ownerId, map.id]);

  const activeCount = locations.filter((l) => !l.deletedAt).length;
  const shareUrl = existingShare ? buildShareUrl(existingShare.id) : '';

  const handleAddEmail = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleaned = emailDraft.trim().toLowerCase();
    if (!cleaned) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (viewerEmails.includes(cleaned)) {
      setEmailDraft('');
      return;
    }
    if (viewerEmails.length >= 50) {
      setErrorMsg('You can share with up to 50 specific email addresses.');
      return;
    }
    setViewerEmails((prev) => [...prev, cleaned]);
    setEmailDraft('');
  };

  const handlePublish = async () => {
    setErrorMsg(null);
    setSaving(true);
    try {
      const saved = await publishOrUpdateSharedMap({
        existingShareId: existingShare?.id || null,
        ownerId,
        ownerName,
        ownerEmail,
        map,
        locations,
        categories,
        featureCustomFields,
        visibility,
        viewerEmails,
      });
      setExistingShare(saved);
      onStatusToast(
        existingShare ? 'Shared view updated.' : 'View-only link created.',
        'success',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save sharing settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleStopSharing = async () => {
    if (!existingShare) return;
    setRemoving(true);
    setErrorMsg(null);
    try {
      await deleteSharedMap(existingShare.id);
      setExistingShare(null);
      setViewerEmails([]);
      setVisibility('restricted');
      onStatusToast('Stopped sharing this map.', 'info');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not stop sharing.');
    } finally {
      setRemoving(false);
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onStatusToast('Share link copied.', 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMsg('Could not copy automatically. Select and copy the link manually.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-map-title"
      className="fixed inset-0 z-[1000] bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-teal-700/12 text-teal-700 dark:text-teal-400 shrink-0">
              <Share2 className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 id="share-map-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Share map (view only)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {map.name} · {activeCount} {activeCount === 1 ? 'location' : 'locations'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto atlas-scroll space-y-5 text-xs">
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading sharing settings…
            </div>
          ) : (
            <>
              {errorMsg && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200"
                >
                  {errorMsg}
                </div>
              )}

              {/* Access mode */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  Who can view
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setVisibility('restricted')}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      visibility === 'restricted'
                        ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                      <Lock className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      Only invited users
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Only people whose emails you add below can view.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVisibility('anyone_signed_in')}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      visibility === 'anyone_signed_in'
                        ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                      <Globe className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      Anyone with link
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Any signed-in user with the link can view.
                    </p>
                  </button>
                </div>
              </div>

              {/* Invite by email */}
              <div className="space-y-2.5">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  Invite viewers by email
                </div>
                <form onSubmit={handleAddEmail} className="flex items-center gap-2">
                  <input
                    type="email"
                    value={emailDraft}
                    onChange={(e) => setEmailDraft(e.target.value)}
                    placeholder="name@example.com"
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-teal-600"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 h-9 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-medium cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </form>

                {viewerEmails.length > 0 && (
                  <ul className="space-y-1.5 max-h-36 overflow-y-auto atlas-scroll">
                    {viewerEmails.map((em) => (
                      <li
                        key={em}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700"
                      >
                        <span className="truncate text-slate-800 dark:text-slate-200">{em}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] text-slate-500">Viewer</span>
                          <button
                            type="button"
                            onClick={() =>
                              setViewerEmails((prev) => prev.filter((item) => item !== em))
                            }
                            aria-label={`Remove ${em}`}
                            className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Active share link */}
              {existingShare && (
                <div className="p-3.5 rounded-xl bg-teal-50/60 dark:bg-teal-950/35 border border-teal-200 dark:border-teal-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-teal-900 dark:text-teal-200">
                      Share link active
                    </span>
                    <span className="text-[10px] text-teal-800/80 dark:text-teal-300/80">
                      Updated {new Date(existingShare.updatedAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={shareUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className="flex-1 h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800 text-[11px] font-mono text-slate-700 dark:text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer shrink-0"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Viewers can explore the map, inspect pins, and copy coordinates, but cannot edit, add, or delete your data. Click <strong>Update shared view</strong> whenever you want to publish new edits.
              </p>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between gap-2">
          <div>
            {existingShare && (
              <button
                type="button"
                disabled={removing || saving}
                onClick={() => setConfirmStopSharing(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer disabled:opacity-60"
              >
                {removing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Stop sharing
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={saving || removing || loading}
              onClick={handlePublish}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : existingShare ? (
                <RefreshCw className="w-3.5 h-3.5" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              {existingShare ? 'Update shared view' : 'Create share link'}
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmStopSharing}
        title={`Stop sharing "${map.name}"?`}
        message="Anyone using the current share link will immediately lose view access. Your original map and data will stay safe."
        confirmLabel="Stop sharing"
        busy={removing}
        onCancel={() => setConfirmStopSharing(false)}
        onConfirm={async () => {
          await handleStopSharing();
          setConfirmStopSharing(false);
        }}
      />
    </div>
  );
}
