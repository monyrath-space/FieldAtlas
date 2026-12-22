import { Clock } from 'lucide-react';
import { FeatureHistoryEntry } from '../types/atlas';

interface HistoryPanelProps {
  entries: FeatureHistoryEntry[];
  filterLabel?: string;
}

export function HistoryPanel({ entries, filterLabel }: HistoryPanelProps) {
  if (entries.length === 0) {
    return (
      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
        No recorded changes yet{filterLabel ? ` for ${filterLabel}` : ''}.
      </div>
    );
  }

  return (
    <div className="divide-y divide-slate-900/5 dark:divide-white/5 text-xs">
      {entries.map((entry) => (
        <div key={entry.id} className="px-3.5 py-2.5 flex items-start gap-2.5">
          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium text-slate-800 dark:text-slate-100 leading-snug">
              {entry.summary}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {entry.actor} · {new Date(entry.timestamp).toLocaleString()}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
