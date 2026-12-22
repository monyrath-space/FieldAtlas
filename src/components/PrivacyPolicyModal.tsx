import { ShieldCheck, X } from 'lucide-react';
import { SUPER_ADMIN_EMAIL } from '../types/atlas';

interface PrivacyPolicyModalProps {
  open: boolean;
  onClose: () => void;
}

export function PrivacyPolicyModal({ open, onClose }: PrivacyPolicyModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-policy-title"
      className="fixed inset-0 z-[1200] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[88vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden text-slate-900 dark:text-slate-100">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-teal-700/12 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div>
              <h2 id="privacy-policy-title" className="text-base font-semibold">
                Privacy Policy &amp; Platform Governance
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Multi-user data separation, sharing, and administrator disclosure
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy policy"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs sm:text-[13px] text-slate-700 dark:text-slate-300 leading-relaxed">
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              1. Independent User Workspaces &amp; Default Privacy
            </h3>
            <p>
              Each registered Google account receives an independent FieldAtlas workspace. Every mapping project you create is <strong className="font-semibold text-slate-900 dark:text-white">private by default</strong> and isolated from other accounts. Sharing the main website link allows visitors to sign in to their own workspace and does not expose your personal projects or pins.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              2. Project Sharing &amp; Collaboration Controls
            </h3>
            <p>
              Project owners control access to individual projects using email invitations or project sharing links with explicit permission roles:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-slate-600 dark:text-slate-300">
              <li><strong className="font-semibold text-slate-800 dark:text-slate-100">Owner:</strong> Full project control, including deleting, restoring, and managing collaborator permissions.</li>
              <li><strong className="font-semibold text-slate-800 dark:text-slate-100">Editor:</strong> View and modify project locations, layers, styles, shapes, and records.</li>
              <li><strong className="font-semibold text-slate-800 dark:text-slate-100">Viewer:</strong> Read-only access to maps, attributes, and exported copies.</li>
            </ul>
            <p>
              Project owners may downgrade or revoke collaborator access at any time, enforced on both the interface and database rules.
            </p>
          </section>

          <section className="space-y-1.5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              3. Super Administrator Oversight &amp; Data Recovery Disclosure
            </h3>
            <p>
              To maintain platform security, prevent abuse, and recover accidentally deleted work, the platform owner and authorized Super Administrator (<span className="font-mono text-xs">{SUPER_ADMIN_EMAIL}</span>) retains authorized administrative access to:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-slate-600 dark:text-slate-300">
              <li>View registered user profiles, account status (active or suspended), editing privileges, login counts, and storage consumption.</li>
              <li>Inspect, edit, restore, or manage user projects and automated deletion backup snapshots for disaster recovery.</li>
              <li>Review platform activity records (sign-ins, project creations, updates, deletions, sharing changes, imports/uploads, and exports/downloads).</li>
            </ul>
            <p className="font-medium text-slate-800 dark:text-slate-200">
              All administrative actions—such as changing user account status, permissions, or restoring projects—are permanently recorded in an immutable Administrator Audit Log.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              4. Activity History &amp; Backup Snapshots
            </h3>
            <p>
              FieldAtlas records security and operational events (account sign-in timestamps, project lifecycle actions, sharing changes, file uploads/imports, and exports/downloads) to protect workspace integrity. When projects are moved to Trash or deleted, an automatic recovery snapshot may be retained so owners or the Super Administrator can restore lost data.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              5. Google Authentication &amp; Optional Google Drive
            </h3>
            <p>
              Google Sign-In is used strictly to verify your identity (name, email address, and profile photo). If you choose to connect Google Drive for manual JSON/KML backups, access is scoped only to files created by FieldAtlas inside your dedicated Google Drive backup folder.
            </p>
          </section>
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            By signing in and using FieldAtlas, you acknowledge this policy.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl cursor-pointer whitespace-nowrap"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
