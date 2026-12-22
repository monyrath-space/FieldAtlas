import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectShareUrl,
  canUserEditProjectData,
  canUserManageProjectSharing,
  computePlatformStats,
  estimateLocationsStorageBytes,
  filterAndSortProjects,
  formatStorageBytes,
  isSuperAdminEmail,
  normalizeCollaborators,
  resolveUserProjectRole,
  updateProjectStatsInList,
} from './projectAccess';
import {
  ActivityLogRecord,
  DEFAULT_CATEGORIES,
  LocationRecord,
  ProjectRecord,
  SUPER_ADMIN_EMAIL,
  UserProfileRecord,
} from '../types/atlas';

function makeProject(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id: 'prj-1',
    ownerId: 'owner-1',
    ownerName: 'Owner One',
    ownerEmail: 'owner1@example.com',
    name: 'Rural Water Survey',
    description: 'Boreholes and hand pumps',
    projectTeam: 'Water',
    defaultCategoryId: DEFAULT_CATEGORIES[0].id,
    visibility: 'private',
    linkRole: 'viewer',
    memberEmails: [],
    editorEmails: [],
    viewerEmails: [],
    categories: DEFAULT_CATEGORIES,
    pinCount: 12,
    layerCount: 2,
    storageBytes: 24000,
    deletedAt: null,
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

test('unchanged calculated project statistics preserve state identity across repeated saves', () => {
  const original = [makeProject(), makeProject({ id: 'other' })];
  const changed = updateProjectStatsInList(original, 'prj-1', 13, 3, 25000);
  assert.notStrictEqual(changed, original);
  assert.strictEqual(changed[1], original[1]);
  assert.equal(changed[0].pinCount, 13);
  for (let i = 0; i < 5; i += 1) {
    assert.strictEqual(updateProjectStatsInList(changed, 'prj-1', 13, 3, 25000), changed);
  }
  assert.strictEqual(updateProjectStatsInList(changed, 'missing', 1, 1, 1), changed);
});

test('isSuperAdminEmail strictly requires verified matching email', () => {
  assert.equal(isSuperAdminEmail(SUPER_ADMIN_EMAIL, true), true);
  assert.equal(isSuperAdminEmail(` ${SUPER_ADMIN_EMAIL.toUpperCase()} `, true), true);
  assert.equal(isSuperAdminEmail(SUPER_ADMIN_EMAIL, false), false);
  assert.equal(isSuperAdminEmail('other@example.com', true), false);
});

test('resolveUserProjectRole enforces private-by-default and RBAC levels', () => {
  const priv = makeProject();
  assert.equal(resolveUserProjectRole(priv, 'owner-1', 'owner1@example.com', false), 'owner');
  assert.equal(resolveUserProjectRole(priv, 'stranger-1', 'stranger@example.com', false), null);
  assert.equal(resolveUserProjectRole(priv, 'admin-1', SUPER_ADMIN_EMAIL, true), 'owner');

  const shared = makeProject({
    visibility: 'restricted',
    memberEmails: ['editor@example.com', 'viewer@example.com'],
    editorEmails: ['editor@example.com'],
    viewerEmails: ['viewer@example.com'],
  });
  assert.equal(resolveUserProjectRole(shared, 'u2', 'EDITOR@example.com', false), 'editor');
  assert.equal(resolveUserProjectRole(shared, 'u3', 'viewer@example.com', false), 'viewer');
  assert.equal(resolveUserProjectRole(shared, 'u4', 'other@example.com', false), null);

  const linkProject = makeProject({
    visibility: 'anyone_signed_in',
    linkRole: 'editor',
  });
  assert.equal(resolveUserProjectRole(linkProject, 'u4', 'anyone@example.com', false), 'editor');

  const deleted = makeProject({
    deletedAt: '2026-01-05T00:00:00.000Z',
    visibility: 'anyone_signed_in',
    editorEmails: ['editor@example.com'],
    memberEmails: ['editor@example.com'],
  });
  assert.equal(resolveUserProjectRole(deleted, 'u2', 'editor@example.com', false), null);
  assert.equal(resolveUserProjectRole(deleted, 'owner-1', 'owner1@example.com', false), 'owner');
});

test('canUserEditProjectData and canUserManageProjectSharing obey role and suspension', () => {
  assert.equal(canUserEditProjectData('owner', true, false), true);
  assert.equal(canUserEditProjectData('editor', true, false), true);
  assert.equal(canUserEditProjectData('viewer', true, false), false);
  assert.equal(canUserEditProjectData('editor', false, false), false);
  assert.equal(canUserEditProjectData('viewer', false, true), true);

  assert.equal(canUserManageProjectSharing('owner', false), true);
  assert.equal(canUserManageProjectSharing('editor', false), false);
  assert.equal(canUserManageProjectSharing('viewer', false), false);
  assert.equal(canUserManageProjectSharing(null, true), true);
});

test('normalizeCollaborators deduplicates emails, resolves editor precedence, and skips owner', () => {
  const res = normalizeCollaborators(
    [
      { email: 'OWNER1@example.com', role: 'editor' },
      { email: 'alice@example.com', role: 'viewer' },
      { email: 'ALICE@example.com', role: 'editor' },
      { email: 'bob@example.com', role: 'viewer' },
      { email: 'invalid-email', role: 'viewer' },
    ],
    'owner1@example.com',
  );
  assert.deepEqual(res.editorEmails, ['alice@example.com']);
  assert.deepEqual(res.viewerEmails, ['bob@example.com']);
  assert.deepEqual(res.memberEmails, ['alice@example.com', 'bob@example.com']);
});

test('filterAndSortProjects handles owned, shared, trash, team, search, and sorting', () => {
  const p1 = makeProject({ id: 'p1', name: 'Alpha', ownerId: 'u1', pinCount: 5, projectTeam: 'Health', updatedAt: '2026-01-02T00:00:00Z' });
  const p2 = makeProject({ id: 'p2', name: 'Beta', ownerId: 'u2', pinCount: 30, projectTeam: 'Water', updatedAt: '2026-01-04T00:00:00Z' });
  const p3 = makeProject({ id: 'p3', name: 'Deleted', ownerId: 'u1', deletedAt: '2026-01-05T00:00:00Z' });

  assert.deepEqual(
    filterAndSortProjects([p1, p2, p3], {
      userUid: 'u1',
      scope: 'all',
      search: '',
      team: 'all',
      sort: 'pins',
    }).map((p) => p.id),
    ['p2', 'p1'],
  );

  assert.deepEqual(
    filterAndSortProjects([p1, p2, p3], {
      userUid: 'u1',
      scope: 'owned',
      search: '',
      team: 'all',
      sort: 'name',
    }).map((p) => p.id),
    ['p1'],
  );

  assert.deepEqual(
    filterAndSortProjects([p1, p2, p3], {
      userUid: 'u1',
      scope: 'shared',
      search: 'water',
      team: 'Water',
      sort: 'updated',
    }).map((p) => p.id),
    ['p2'],
  );

  assert.deepEqual(
    filterAndSortProjects([p1, p2, p3], {
      userUid: 'u1',
      scope: 'trash',
      search: '',
      team: 'all',
      sort: 'updated',
    }).map((p) => p.id),
    ['p3'],
  );
});

test('storage formatting, estimation, URL builder, and platform stats compute accurately', () => {
  assert.equal(formatStorageBytes(512), '512 B');
  assert.equal(formatStorageBytes(2048), '2.0 KB');
  assert.equal(formatStorageBytes(3 * 1024 * 1024), '3.00 MB');

  const locs: LocationRecord[] = [
    {
      id: 'l1',
      mapId: 'p1',
      ownerId: 'u1',
      name: 'Well 1',
      categoryId: 'general',
      color: '#0F766E',
      lat: 11.5,
      lng: 104.9,
      coordinateSource: 'manual',
      accuracyMeters: null,
      verifiedAt: null,
      village: '',
      commune: '',
      district: '',
      province: '',
      placeDescription: '',
      status: 'Verified',
      notes: 'Ten chars!',
      surveyDate: '2026-01-01',
      responsibleStaff: 'Tester',
      photos: [{ id: 'ph1', caption: '', capturedAt: '2026-01-01', contentType: 'image/jpeg', sizeBytes: 15000 }],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      createdBy: 'Tester',
      updatedBy: 'Tester',
      deletedAt: null,
      deletedWithMapId: null,
      version: 1,
    },
  ];
  assert.equal(estimateLocationsStorageBytes(locs), 480 + 10 + 15000);

  assert.equal(
    buildProjectShareUrl('prj-99', 'https://fieldatlas.app/?share=old'),
    'https://fieldatlas.app/?project=prj-99',
  );

  const now = Date.parse('2026-05-01T12:00:00Z');
  const users: UserProfileRecord[] = [
    {
      uid: 'u1',
      email: 'a@test.com',
      displayName: 'A',
      photoURL: '',
      role: 'super_admin',
      status: 'active',
      canEdit: true,
      storageBytes: 1000,
      projectCount: 1,
      loginCount: 3,
      lastLoginAt: '2026-05-01T10:00:00Z',
      privacyAcknowledgedAt: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-05-01T10:00:00Z',
    },
    {
      uid: 'u2',
      email: 'b@test.com',
      displayName: 'B',
      photoURL: '',
      role: 'user',
      status: 'suspended',
      canEdit: false,
      storageBytes: 500,
      projectCount: 1,
      loginCount: 1,
      lastLoginAt: '2026-04-01T10:00:00Z',
      privacyAcknowledgedAt: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-04-01T10:00:00Z',
    },
  ];
  const logs: ActivityLogRecord[] = [
    {
      id: 'log-1',
      actorUid: 'u1',
      actorEmail: 'a@test.com',
      actorName: 'A',
      action: 'login',
      targetType: 'user',
      targetId: 'u1',
      targetName: 'A',
      ownerUid: 'u1',
      details: 'Signed in',
      isAdminAction: false,
      createdAt: '2026-05-01T11:00:00Z',
    },
  ];
  const stats = computePlatformStats(
    users,
    [makeProject({ id: 'p1', visibility: 'private', pinCount: 10, storageBytes: 1000 }), makeProject({ id: 'p2', deletedAt: '2026-04-10T00:00:00Z', visibility: 'restricted', memberEmails: ['b@test.com'], pinCount: 5, storageBytes: 500 })],
    logs,
    now,
  );
  assert.equal(stats.totalUsers, 2);
  assert.equal(stats.activeUsers, 1);
  assert.equal(stats.suspendedUsers, 1);
  assert.equal(stats.totalProjects, 2);
  assert.equal(stats.activeProjects, 1);
  assert.equal(stats.trashedProjects, 1);
  assert.equal(stats.sharedProjects, 1);
  assert.equal(stats.totalPins, 15);
  assert.equal(stats.totalStorageBytes, 1500);
  assert.equal(stats.recentLogins24h, 1);
  assert.equal(stats.recentEvents24h, 1);
});
