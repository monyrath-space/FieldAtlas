# FieldAtlas Multi-Project & Admin Security Specification

## Data Invariants
1. All mapping projects (`/projects/{projectId}`) are private by default (`visibility: 'private'`). Cross-user access is impossible unless the user's verified email is explicitly listed in `editorEmails`/`viewerEmails`, the project has `visibility == 'anyone_signed_in'`, or the user is an authorized Super Administrator (`monyrathket@gmail.com` with `email_verified == true` or verified doc in `/admins/{uid}`).
2. Role-Based Access Control (RBAC):
   - **Owner**: Full control over `/projects/{projectId}` (metadata, sharing permissions, collaborators, Trash/delete) and all subcollections (`/locations`, `/photos`, `/extensions`).
   - **Editor**: Read/write access to project subcollections (`/locations`, `/photos`, `/extensions`) and project `pinCount`/`layerCount`/`storageBytes`/`categories`; strictly forbidden from changing `ownerId`, `visibility`, `linkRole`, `memberEmails`, `editorEmails`, `viewerEmails`, or deleting/trashing the project.
   - **Viewer**: Strictly read-only access; every write on `/projects`, `/locations`, `/photos`, or `/extensions` is denied at Firestore rules level.
3. Suspended accounts (`userProfiles/{uid}.status == 'suspended'`) or read-only locked accounts (`canEdit == false`) are blocked at both frontend and Firestore security rules.
4. Privilege escalation prevention: regular users cannot create/modify `/admins/{uid}`, nor change their own `role`, `status`, or `canEdit` fields in `/userProfiles/{uid}`.
5. Lazy-loaded subcollections (`/projects/{projectId}/locations`, `/photos`, `/extensions`) evaluate parent `/projects/{projectId}` authorization via `get()` so revoking a user's access immediately locks out subcollection reads and writes.
6. Immutable Audit & Activity Logs: `/activityLogs/{logId}` and `/adminAuditLogs/{logId}` disallow all `update` and `delete` operations (`allow update, delete: if false;`), and non-admins cannot forge `isAdminAction: true` or write to `/adminAuditLogs`.
7. Server Timestamps & Strict Schema Validation: Every `create` asserts `createdAt == request.time`, every `update` asserts `updatedAt == request.time`, and every collection enforces strict `keys().hasAll(...) && keys().hasOnly(...)` plus `diff().affectedKeys().hasOnly(...)` on updates.

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unverified Admin Email Spoof**: User with `email: "monyrathket@gmail.com"`, `email_verified: false` reading `/adminAuditLogs`. -> Denied by `isSuperAdmin()` requiring `request.auth.token.email_verified == true`.
2. **Self-Promotion in Profile Update**: Standard user updating `/userProfiles/{uid}` with `{ role: "super_admin" }`. -> Denied by `incoming().role == existing().role` and `affectedKeys().hasOnly(...)`.
3. **Self-Adding to `/admins`**: Standard user creating `/admins/{uid}`. -> Denied by `allow create: if isSuperAdmin()`.
4. **Cross-User Private Project Read**: User B reading User A's private `/projects/{projectId}`. -> Denied by `canReadProject(resource.data)`.
5. **List Scraping Without Scope**: User querying `/projects` without `ownerId` or `memberEmails` filter. -> Denied by `allow list` checking `resource.data.ownerId == request.auth.uid || email in resource.data.memberEmails || isSuperAdmin()`.
6. **Viewer Escalation on Location Write**: User listed only in `viewerEmails` creating `/projects/{projectId}/locations/{locId}`. -> Denied by `canEditProjectData(parent.data)`.
7. **Editor Permission Hijack**: User in `editorEmails` updating `/projects/{projectId}` with `{ ownerId: editorUid }` or `{ visibility: "private" }`. -> Denied by editor `affectedKeys().hasOnly(...)` and immutable `ownerId`/`visibility`/`memberEmails`.
8. **Suspended User Write**: User with `userProfiles/{uid}.status == 'suspended'` creating a project or location. -> Denied by `isActiveUser()`.
9. **Shadow Field Injection**: Owner creating a project with extra key `{ isFeatured: true }`. -> Denied by `keys().hasOnly(...)` in `isValidProject()`.
10. **Forged Admin Activity Log**: Regular user writing `/activityLogs/{logId}` with `{ isAdminAction: true }`. -> Denied by `(!incoming().isAdminAction || isSuperAdmin())`.
11. **Tampering with Admin Audit Log**: Any user (even Super Admin) attempting `update` or `delete` on `/adminAuditLogs/{logId}`. -> Denied by `allow update, delete: if false;`.
12. **Client Timestamp Spoofing**: User creating a location with backdated `createdAt`. -> Denied by `incoming().createdAt == request.time`.
