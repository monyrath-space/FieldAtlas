import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

const CHUNK_RELOAD_KEY = 'fieldatlas:chunk-reload-attempted';

export function isChunkLoadError(message: string): boolean {
  return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk [\d]+ failed|ChunkLoadError/i.test(
    message,
  );
}

export async function reloadWithFreshAssets(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => /workbox|precache/i.test(k))
          .map((k) => caches.delete(k).catch(() => false)),
      );
    }
  } catch {
    // Best-effort cache cleanup before reload
  }
  window.location.reload();
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '', isChunkError: false };

  static getDerivedStateFromError(error: Error): State {
    const message = error?.message || 'An unexpected error occurred.';
    return {
      hasError: true,
      message,
      isChunkError: isChunkLoadError(message),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('FieldAtlas ErrorBoundary:', error, info);
    if (isChunkLoadError(error?.message || '')) {
      try {
        if (!sessionStorage.getItem(CHUNK_RELOAD_KEY)) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
          void reloadWithFreshAssets();
        }
      } catch {
        // sessionStorage unavailable
      }
    }
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      if (this.state.isChunkError) {
        friendly =
          'A newer version of FieldAtlas was deployed while this tab was open. Please reload to load the latest files.';
      } else {
        try {
          const parsed = JSON.parse(this.state.message);
          if (parsed?.error && parsed?.operationType) {
            friendly = `Database ${parsed.operationType} failed on ${parsed.path || 'workspace'}: ${parsed.error}`;
          }
        } catch {
          // plain text error message
        }
      }

      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-3 text-red-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-lg font-semibold text-slate-900">
                {this.state.isChunkError ? 'App update available' : 'Workspace error'}
              </h1>
            </div>
            <p className="text-sm text-slate-600 mb-5 break-words leading-relaxed">
              {friendly}
            </p>
            <button
              type="button"
              onClick={() => {
                try {
                  sessionStorage.removeItem(CHUNK_RELOAD_KEY);
                } catch {
                  // ignore
                }
                void reloadWithFreshAssets();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-atlas-600 hover:bg-atlas-700 rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              {this.state.isChunkError ? 'Reload latest version' : 'Reload FieldAtlas'}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
