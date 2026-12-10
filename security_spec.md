# Security Specification — LMMS Web Studio Online Songs

## 1. Data Invariants
1. Every `PublishedSong` belongs strictly to `authorUid == request.auth.uid` on creation and `authorUid` is immutable thereafter.
2. No PII (`email`, `phone`, `address`) is ever written to `published_songs` or `likes`.
3. `createdAt` and `updatedAt` are server timestamps (`request.time`) and cannot be forged or mutated backwards.
4. `likesCount` always starts at `0` on song creation and can only increment/decrement by `1` atomically alongside a batched create/delete of `/published_songs/{songId}/likes/{request.auth.uid}` (`existsAfter` / `!existsAfter`).
5. Unauthenticated users or non-owners can only read `visibility == 'public'` documents and can never modify or delete another author's song.
6. All string fields enforce explicit bounds (`size()`) and IDs match `^[a-zA-Z0-9_-]+$`.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoofing on Create**: Signed-in user A creates `published_songs/s1` with `authorUid: "userB"`.
2. **Pre-inflated Likes on Create**: Signed-in user creates song with `likesCount: 9999`.
3. **Ghost Field Injection**: Create/update includes extra field `{ isFeatured: true }`.
4. **Unverified Email Write**: Signed-in user with `email_verified == false` attempts to publish a song.
5. **Backdated Timestamp**: Create sets `createdAt` to client past timestamp instead of `serverTimestamp()`.
6. **Non-Owner Song Edit**: User B attempts to change `title` or `projectData` of User A's song.
7. **Non-Owner Delete**: User B attempts to delete User A's song.
8. **Out-of-Bounds String (DoW)**: Song `title` exceeds 80 chars or `authorName` exceeds 50 chars.
9. **Malformed ID Poisoning**: Document path uses `songId` containing special characters or > 128 chars.
10. **Non-Atomic Like Counter Tampering**: User updates `likesCount` directly (`+1`) without creating `/likes/{uid}` in the same atomic batch.
11. **Multi-Step Like Jump**: Batch updates `likesCount` by `+10` instead of `+1`.
12. **Subcollection Spoofed Like**: User A attempts to create `/published_songs/s1/likes/userB`.
