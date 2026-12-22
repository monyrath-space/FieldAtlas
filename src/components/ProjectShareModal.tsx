import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Lock,
  MailPlus,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  ProjectMemberDisplay,
  ProjectRecord,
  ProjectVisibility,
  ShareAccessRole,
} from '../types/atlas';
import {
  buildProjectShareUrl,
  extractCollaboratorList,
  normalizeEmail,
} from '../utils/projectAccess';

interface ProjectShareModalProps {
  project: ProjectRecord;
  actor: { uid: string; email: string; name: string };
  onSaveSharing: (params: {
    project: ProjectRecord;
    visibility: ProjectVisibility;
    linkRole: ShareAccessRole;
    members: ProjectMemberDisplay[];
    actionSummary?: string;
  }) => Promise<ProjectRecord>;
  onClose: () => void;
  onStatusToast: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function ProjectShareModal({
  project,
  onSaveSharing,
  onClose,
  onStatusToast,
}: ProjectShareModalProps) {
  const [visibility, setVisibility] = useState<ProjectVisibility>(project.visibility);
  const [linkRole, setLinkRole] = useState<ShareAccessRole>(project.linkRole);
  const [members, setMembers] = useState<ProjectMemberDisplay[]>(() =>
    extractCollaboratorList(project),
  );
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<ShareAccessRole>('viewer');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shareUrl = useMemo(() => buildProjectShareUrl(project.id), [project.id]);

  const handleInvite = () => {
    const email = normalizeEmail(inviteEmail);
    if (!email || !email.includes('@') || !email.includes('.')) {
      setError('Enter a valid Google email address.');
      return;
    }
    if (email === normalizeEmail(project.ownerEmail)) {
      setError('You are already the project owner.');
      return;
    }
    setError(null);
    setMembers((prev) => {
      const existing = prev.find((m) => m.email === email);
      if (existing) {
        return prev.map((m) => (m.email === email ? { ...m, role: inviteRole } : m));
      }
      return [...prev, { email, role: inviteRole }];
    });
    if (visibility === 'private') {
      setVisibility('restricted');
    }
    setInviteEmail('');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onStatusToast('Project link copied.', 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onStatusToast('Copy the link from the box.', 'info');
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSaveSharing({
        project,
        visibility,
        linkRole,
        members,
        actionSummary: `Updated access (${visibility}, ${members.length} collaborators)`,
      });
      onStatusToast('Sharing settings updated.', 'success');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save sharing permissions.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-share-title"
      className="fixed inset-0 z-[1100] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden text-slate-900 dark:text-slate-100">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 id="project-share-title" className="text-base font-semibold flex items-center gap-2 truncate">
              <Share2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span className="truncate">Share &ldquo;{project.name}&rdquo;</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Invite collaborators or configure project link access.
            </p>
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

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs">
          {error && (
            <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Email Invitation */}
          <div className="space-y-2">
            <label htmlFor="invite-email-input" className="block text-xs font-semibold">
              Add people by email
            </label>
            <div className="flex items-center gap-2">
              <input
                id="invite-email-input"
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleInvite();
                  }
                }}
                placeholder="colleague@example.com"
                className="flex-1 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs focus:outline-none focus:border-teal-600"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as ShareAccessRole)}
                aria-label="Invited person role"
                className="h-9 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                <option value="viewer">Viewer</option>
                <option value="editor">Editor</option>
              </select>
              <button
                type="button"
                onClick={handleInvite}
                className="h-9 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <MailPlus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          </div>

          {/* People with access */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              People with access
            </h3>
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium truncate">{project.ownerName}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {project.ownerEmail}
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                  Owner
                </span>
              </div>

              {members.length === 0 ? (
                <div className="px-3.5 py-3 text-[11px] text-slate-400 dark:text-slate-500">
                  No collaborators invited yet.
                </div>
              ) : (
                members.map((m) => (
                  <div key={m.email} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{m.email}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        value={m.role}
                        onChange={(e) => {
                          const nextRole = e.target.value as ShareAccessRole;
                          setMembers((prev) =>
                            prev.map((x) => (x.email === m.email ? { ...x, role: nextRole } : x)),
                          );
                        }}
                        aria-label={`Role for ${m.email}`}
                        className="h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px]"
                      >
                        <option value="viewer">Viewer</option>
                        <option value="editor">Editor</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setMembers((prev) => prev.filter((x) => x.email !== m.email))
                        }
                        aria-label={`Revoke access for ${m.email}`}
                        title="Revoke access"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* General Link Access */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              General access &amp; link sharing
            </h3>

            <div className="space-y-1.5">
              {(
                [
                  {
                    id: 'private',
                    title: 'Private (Only owner)',
                    desc: 'Only you can open this project.',
                    icon: Lock,
                  },
                  {
                    id: 'restricted',
                    title: 'Invited collaborators only',
                    desc: 'Only people listed above can access via sign-in.',
                    icon: Users,
                  },
                  {
                    id: 'anyone_signed_in',
                    title: 'Anyone signed in with the link',
                    desc: 'Any signed-in FieldAtlas user with this URL can open it.',
                    icon: Globe,
                  },
                ] as { id: ProjectVisibility; title: string; desc: string; icon: typeof Lock }[]
              ).map((opt) => {
                const Icon = opt.icon;
                const active = visibility === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setVisibility(opt.id)}
                    className={`w-full p-2.5 rounded-xl border text-left flex items-start gap-2.5 cursor-pointer transition-colors ${
                      active
                        ? 'border-teal-600 bg-teal-500/8 dark:bg-teal-500/15'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        active ? 'text-teal-700 dark:text-teal-400' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-xs">{opt.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{opt.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {visibility === 'anyone_signed_in' && (
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <span className="text-xs font-medium">Permission for link visitors</span>
                <select
                  value={linkRole}
                  onChange={(e) => setLinkRole(e.target.value as ShareAccessRole)}
                  aria-label="Link access permission level"
                  className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                >
                  <option value="viewer">Viewer (read-only)</option>
                  <option value="editor">Editor (can modify)</option>
                </select>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                readOnly
                value={shareUrl}
                aria-label="Project sharing link"
                className="flex-1 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-[11px] text-slate-600 dark:text-slate-300"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-teal-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-xl cursor-pointer whitespace-nowrap"
          >
            {saving ? 'Saving…' : 'Save permissions'}
          </button>
        </div>
      </div>
    </div>
  );
}
