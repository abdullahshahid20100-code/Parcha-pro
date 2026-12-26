# Auto Paper Maker — Security Specification

## 1. Data Invariants

1. **Identity & Privilege Isolation**: Only accounts listed in `/admins/{uid}` or matching the verified bootstrap administrator email (`email_verified == true`) can create, update, or delete shared curriculum records (`classes`, `subjects`, `chapters`, shared `questions`) or manage `/admins`.
2. **No Self-Assigned Admin Role**: During profile creation on `/profiles/{userId}`, non-admin users may only set `role: "user"`. Updates to `role` are strictly restricted to administrators.
3. **PII Isolation**: `/profiles/{userId}` and `/schoolBranding/{userId}` may only be read (`get`) by the owning user (`request.auth.uid == userId`) or an administrator. Blanket reads or cross-user listing are denied.
4. **Catalog Integrity**: Every `subjects` document references an existing `classes` document (`exists()`). Every `chapters` document references existing `classes` and `subjects` documents. Every `questions` document references existing `classes`, `subjects`, and `chapters` documents.
5. **Question Visibility Boundary**: Shared questions (`visibility: "shared"`) may only be created, updated, or deleted by administrators. Regular verified users can only create, edit, and delete their own `visibility: "private"` custom questions.
6. **Saved Paper Ownership**: `/savedPapers/{paperId}` documents are strictly scoped to `resource.data.ownerId == request.auth.uid` (or admin). List queries are enforced directly in rules.
7. **Logo Size & Scheme Safety**: `schoolBranding.logoDataUrl` is bounded to `<= 120000` characters and must begin with `data:image/png;base64,`, `data:image/jpeg;base64,`, `data:image/webp;base64,`, or `https://`. SVG data URLs and `javascript:` schemes are rejected.
8. **Temporal & Immutable Fields**: `createdAt`, `createdBy`, `uid`, and `ownerId` are immutable after creation; `createdAt` on create and `updatedAt` on create/update must equal `request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Fail with `PERMISSION_DENIED`)

1. **Self-Admin Signup**: User creates `/profiles/{uid}` with `{ role: "admin" }` when not in `/admins` and not verified bootstrap email.
2. **Role Escalation Update**: User updates own `/profiles/{uid}` with `{ role: "admin" }`.
3. **Unverified Admin Spoof**: Caller token has `email: "abdullahshahid.20100@gmail.com"` but `email_verified: false` attempting write to `/classes/{id}`.
4. **Shadow Field Injection**: User updates `/schoolBranding/{uid}` with extra field `{ isVerified: true }`.
5. **Cross-User PII Read**: Authenticated User A executes `get('/profiles/userB')` or `get('/schoolBranding/userB')`.
6. **Blanket Paper Scrape**: Authenticated User A executes unfiltered `list('/savedPapers')` expecting User B's papers.
7. **Shared Question Tampering**: Non-admin user attempts `create('/questions/q1', { visibility: 'shared', ... })`.
8. **Orphan Chapter Creation**: Admin attempts to create `/chapters/c1` referencing non-existent `subjectId: "does_not_exist"`.
9. **ID Poisoning**: Attacker writes document with 300-character ID or spaces/symbols (`/questions/bad$id!...`).
10. **Owner Spoofing**: User A creates `/savedPapers/p1` with `ownerId: "userB"`.
11. **Oversized Logo / Script Injection**: User writes `logoDataUrl: "data:image/svg+xml;base64,..."` or a 500 KB string to `/schoolBranding/{uid}`.
12. **Client Timestamp Forgery**: Caller creates `/savedPapers/p1` with `createdAt: "1999-01-01T00:00:00Z"` instead of `serverTimestamp()`.
