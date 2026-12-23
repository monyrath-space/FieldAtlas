import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDriveStatus,
  DRIVE_EXPIRING_SOON_MS,
  DRIVE_TOKEN_TTL_MS,
  formatDriveRemaining,
  shouldCheckDriveHealth,
} from './driveStatus';

test('computeDriveStatus distinguishes disconnected, missing_scope, expired, revoked, expiring_soon, and connected', () => {
  const now = 1_000_000;

  const initial = computeDriveStatus({ hasToken: false, expiresAt: null, now, reason: 'initial' });
  assert.equal(initial.status, 'disconnected');
  assert.equal(initial.connected, false);
  assert.equal(initial.label, 'Not connected');

  const missingScope = computeDriveStatus({ hasToken: false, expiresAt: null, now, reason: 'missing_scope' });
  assert.equal(missingScope.status, 'disconnected');
  assert.equal(missingScope.label, 'Permission needed');

  const expiredByReason = computeDriveStatus({ hasToken: false, expiresAt: null, now, reason: 'expired' });
  assert.equal(expiredByReason.status, 'expired');
  assert.equal(expiredByReason.connected, false);

  const revoked = computeDriveStatus({ hasToken: false, expiresAt: null, now, reason: 'revoked' });
  assert.equal(revoked.status, 'expired');
  assert.match(revoked.detail, /revoked/i);

  const connected = computeDriveStatus({
    hasToken: true,
    expiresAt: now + DRIVE_TOKEN_TTL_MS,
    now,
    reason: 'none',
  });
  assert.equal(connected.status, 'connected');
  assert.equal(connected.connected, true);
  assert.match(connected.label, /55 min left/);

  const expiringSoon = computeDriveStatus({
    hasToken: true,
    expiresAt: now + DRIVE_EXPIRING_SOON_MS - 10_000,
    now,
    reason: 'none',
  });
  assert.equal(expiringSoon.status, 'expiring_soon');
  assert.equal(expiringSoon.connected, true);

  const expiredByTime = computeDriveStatus({
    hasToken: true,
    expiresAt: now - 1,
    now,
    reason: 'none',
  });
  assert.equal(expiredByTime.status, 'expired');
  assert.equal(expiredByTime.connected, false);
});

test('formatDriveRemaining handles edge cases cleanly', () => {
  assert.equal(formatDriveRemaining(0), 'Expired');
  assert.equal(formatDriveRemaining(-5000), 'Expired');
  assert.equal(formatDriveRemaining(30_000), '< 1 min left');
  assert.equal(formatDriveRemaining(12 * 60_000), '12 min left');
});

test('shouldCheckDriveHealth throttles checks and skips when offline or disconnected', () => {
  const now = 600_000;
  assert.equal(shouldCheckDriveHealth({ hasToken: false, isOnline: true, lastCheckedAt: 0, now }), false);
  assert.equal(shouldCheckDriveHealth({ hasToken: true, isOnline: false, lastCheckedAt: 0, now }), false);
  assert.equal(shouldCheckDriveHealth({ hasToken: true, isOnline: true, lastCheckedAt: now - 1000, now }), false);
  assert.equal(shouldCheckDriveHealth({ hasToken: true, isOnline: true, lastCheckedAt: now - 400_000, now }), true);
});
