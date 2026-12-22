import { AlertCircle, CheckCircle2, Download, Loader2, RefreshCw, Trash2, Upload, X } from 'lucide-react';

export type BackgroundTaskKind = 'import' | 'export' | 'sync' | 'trash' | 'backup' | 'work';

export interface BackgroundTask {
  id: string;
  kind: BackgroundTaskKind;
  label: string;
  detail?: string;
  current: number;
  total: number;
  percent: number;
  status: 'running' | 'done' | 'error';
  error?: string;
}

export interface BackgroundTaskController {
  id: string;
  update: (patch: {
    label?: string;
    detail?: string;
    current?: number;
    total?: number;
    percent?: number;
  }) => void;
  complete: (detail?: string) => void;
  fail: (errorMessage: string) => void;
}

function getTaskIcon(task: BackgroundTask) {
  if (task.status === 'done') {
    return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
  }
  if (task.status === 'error') {
    return <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />;
  }
  switch (task.kind) {
    case 'import':
      return <Upload className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />;
    case 'export':
    case 'backup':
      return <Download className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />;
    case 'sync':
      return <RefreshCw className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0 animate-spin" />;
    case 'trash':
      return <Trash2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />;
    default:
      return <Loader2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0 animate-spin" />;
  }
}

export function BackgroundTaskTray({
  tasks,
  onDismiss,
}: {
  tasks: BackgroundTask[];
  onDismiss: (id: string) => void;
}) {
  if (tasks.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Background progress"
      className="fixed top-16 right-3 sm:right-4 z-[780] flex flex-col gap-2 w-[min(18.5rem,calc(100vw-1.5rem))] pointer-events-none"
    >
      {tasks.map((task) => {
        const clampedPct = Math.max(0, Math.min(100, Math.round(task.percent)));
        const barColor =
          task.status === 'done'
            ? 'bg-emerald-600 dark:bg-emerald-400'
            : task.status === 'error'
              ? 'bg-rose-600 dark:bg-rose-400'
              : 'bg-teal-600 dark:bg-teal-400';

        return (
          <div
            key={task.id}
            className="pointer-events-auto fa-glass-window rounded-xl px-3.5 py-2.5 shadow-lg border border-slate-900/10 dark:border-white/10 space-y-1.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {getTaskIcon(task)}
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {task.label}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`font-mono tabular-nums text-[11px] font-semibold ${
                    task.status === 'done'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : task.status === 'error'
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-teal-700 dark:text-teal-300'
                  }`}
                >
                  {clampedPct}%
                </span>
                {task.status !== 'running' && (
                  <button
                    type="button"
                    onClick={() => onDismiss(task.id)}
                    aria-label={`Dismiss ${task.label}`}
                    className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="h-1.5 rounded-full bg-slate-900/10 dark:bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-[width] duration-150 ${barColor}`}
                style={{ width: `${task.status === 'done' ? 100 : clampedPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
              <span className="truncate">
                {task.status === 'error'
                  ? task.error || 'Task failed.'
                  : task.detail || (task.status === 'done' ? 'Completed' : 'Working…')}
              </span>
              {task.total > 0 && task.status !== 'error' && (
                <span className="font-mono tabular-nums shrink-0">
                  {task.current}/{task.total}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
