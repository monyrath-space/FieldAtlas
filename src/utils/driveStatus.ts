export type DriveConnectionState =
  | 'connected'
  | 'expiring_soon'
  | 'expired'
  | 'disconnected';

export type DriveDisconnectReason =
  | 'none'
  | 'initial'
  | 'signed_out'
  | 'expired'
  | 'revoked'
  | 'missing_scope';

export const DRIVE_TOKEN_TTL_MS = 55 * 60 * 1000;
export const DRIVE_EXPIRING_SOON_MS = 5 * 60 * 1000;
export const DRIVE_HEALTH_CHECK_INTERVAL_MS = 5 * 60 * 1000;

export interface DriveStatusSnapshot {
  status: DriveConnectionState;
  connected: boolean;
  expiresAt: number | null;
  remainingMs: number | null;
  reason: DriveDisconnectReason;
  label: string;
  detail: string;
}

export function formatDriveRemaining(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 'Expired';
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  if (totalMinutes <= 1) return '< 1 min left';
  return `${totalMinutes} min left`;
}

export function computeDriveStatus(params: {
  hasToken: boolean;
  expiresAt: number | null;
  now?: number;
  reason: DriveDisconnectReason;
}): DriveStatusSnapshot {
  const now = params.now ?? Date.now();
  const { hasToken, expiresAt, reason } = params;

  if (!hasToken) {
    if (reason === 'expired' || reason === 'revoked') {
      return {
        status: 'expired',
        connected: false,
        expiresAt: null,
        remainingMs: 0,
        reason,
        label: 'Reconnect required',
        detail:
          reason === 'revoked'
            ? 'Google Drive access was revoked. Reconnect Google Drive to keep imports and backups working.'
            : 'Your Google Drive connection expired. Reconnect Google Drive to keep imports and backups working.',
      };
    }
    if (reason === 'missing_scope') {
      return {
        status: 'disconnected',
        connected: false,
        expiresAt: null,
        remainingMs: null,
        reason,
        label: 'Permission needed',
        detail:
          'Google Drive permission was not granted during sign-in. Reconnect and allow Google Drive access.',
      };
    }
    return {
      status: 'disconnected',
      connected: false,
      expiresAt: null,
      remainingMs: null,
      reason,
      label: 'Not connected',
      detail:
        'Reconnect Google Drive in this tab to browse Drive files and save backups to Google Drive.',
    };
  }

  const remainingMs =
    typeof expiresAt === 'number' && Number.isFinite(expiresAt)
      ? Math.max(0, expiresAt - now)
      : DRIVE_TOKEN_TTL_MS;

  if (remainingMs <= 0) {
    return {
      status: 'expired',
      connected: false,
      expiresAt,
      remainingMs: 0,
      reason: 'expired',
      label: 'Reconnect required',
      detail:
        'Your Google Drive connection expired. Reconnect Google Drive to keep imports and backups working.',
    };
  }

  if (remainingMs <= DRIVE_EXPIRING_SOON_MS) {
    return {
      status: 'expiring_soon',
      connected: true,
      expiresAt,
      remainingMs,
      reason: 'none',
      label: `Expiring soon (${formatDriveRemaining(remainingMs)})`,
      detail: `Your Google Drive session expires in ${formatDriveRemaining(remainingMs).replace(' left', '')}. Refresh now to stay connected.`,
    };
  }

  return {
    status: 'connected',
    connected: true,
    expiresAt,
    remainingMs,
    reason: 'none',
    label: `Connected · ${formatDriveRemaining(remainingMs)}`,
    detail: 'Google Drive is connected for file imports and backups.',
  };
}

export function shouldCheckDriveHealth(params: {
  hasToken: boolean;
  isOnline: boolean;
  lastCheckedAt: number;
  now?: number;
  minIntervalMs?: number;
}): boolean {
  if (!params.hasToken || !params.isOnline) return false;
  const now = params.now ?? Date.now();
  const minIntervalMs = params.minIntervalMs ?? DRIVE_HEALTH_CHECK_INTERVAL_MS;
  return now - params.lastCheckedAt >= minIntervalMs;
}
