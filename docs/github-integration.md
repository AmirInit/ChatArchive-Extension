# Saving to GitHub

GitHub is optional. Local exports work without a token or Git installation. Publishing sends the selected archive, file paths and commit message to GitHub. Repository readers, installed apps and automation may be able to read it. **A private repository does not provide end-to-end encryption.** Data can persist in Git history, caches, clones and even unreachable objects after an interrupted upload.

## Configure a destination

1. Choose a **private** repository on GitHub.com with at least one commit. Initialize a new repository with a README. Use a branch that permits direct commits and avoid repositories with untrusted collaborators or workflows.
2. In [GitHub's fine-grained token settings](https://github.com/settings/personal-access-tokens/new), choose the correct resource owner, a short expiration and **Only select repositories**. Select just the archive repository. Set **Contents** to **Read and write** and keep **Metadata** at **Read-only**. Leave other permissions off. Some organizations require approval. See [GitHub's token instructions](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).
3. In the extension, enter `owner/repository` or `https://github.com/owner/repository`, a branch (blank on connect selects the default), and a dedicated archive root such as `conversations`. Paste the fine-grained token into the token field. Keep tokens out of URLs, titles, folder names, issue reports and conversations.
4. Connect and allow access to `https://api.github.com/*`. The test reads repository metadata and branch information. It makes no trial commit. A successful read does not prove that the token or branch policy allows writes. The first 100 branches are suggested. For another branch enter its exact name.
5. Choose a folder **relative to the root**, or leave the folder empty to use the root itself. Browse existing directories or type a new path such as `Research/Design`. Git creates missing folders with the first archive. Check the final paths even if you changed the title or folder.
6. Review message selection, completeness, private information, file paths and the commit message. Commit messages can be especially visible in notifications and activity feeds. Use a single line of up to 512 characters. Publish only after checking all fields. Follow the returned links to inspect the result.

Reconnect with an empty token field to retest the current session, or enter a new token to replace it after successful validation. **Disconnect** clears the session token for that repository, including other profiles for the same repository. The optional API permission is shared by all profiles and can be removed in browser extension settings. Revoke lost or unused tokens separately in GitHub settings.

Tokens are held in [trusted extension session storage](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session). Restarting the browser, reloading, updating or disabling the extension clears them. The destination uses a fixed API origin, refuses redirects, omits cookies and referrers, and checks optional host permission on each request. It never uses browser login cookies or Git CLI credentials.

## Repeated exports and the index

The archive identity is scoped to the selected repository, branch and archive root. Keep the same account label across computers for the same provider account. See the [archive format](archive-format.md) for identity and fallback details.

Within the root, the first save chooses a folder. A later title edit updates the archive in place. Choosing a different destination folder for an indexed conversation does not move it. **The path shown at review wins.** Changing the root creates a separate collection. Preserve every previously uploaded format on updates to avoid stale or accidentally deleted files. Adding a format is supported.

| Capture state | Key suffix | Update behavior |
| --- | --- | --- |
| Complete | Empty | Updates the complete archive |
| Selected branch | `-branch` | Updates the branch slot for that conversation |
| Unverified | `-unverified` | Updates the unverified slot |
| Partial or selected messages | `-partial-<package hash>` | Different partial snapshots stay separate |

These slots protect complete archives from weaker captures. A changed unverified capture can replace an earlier one after review and a metadata check. The adapter verifies the existing metadata blob against its Git ID. A lower message count blocks replacement even for older v1 metadata. When recorded, lower text, Writing Block, rich block, attachment, model or timestamp counts, loss of a verified boundary or provider date and new omission categories also block replacement. Save locally and compare legitimate shortening or regeneration by hand. Equal or higher aggregate counts cannot detect all substitutions. Git preserves earlier revisions. A branch slot is shared across branch selections for the same conversation until stable provider branch IDs are available.

Each index record lives at `<root>/archive-index/<id><suffix>.json`. Its version 1 fields are `version`, `id`, `completeness`, `hash` (the package hash), `path` (relative to the root) and `blobs` (file names to Git object IDs). Index keys use full lowercase SHA-256 values. Folder names use a sanitized title followed by `--` and the same key with hashes shortened to 24 hexadecimal characters. Occupied folders without a matching index are refused. Git object IDs are used for comparison with existing tree entries. Archive file checksums use SHA-256.

Copy the index with the archives when moving a collection. A fresh extension installation can recover the mapping directly from the selected branch. A missing record may lead to a duplicate if the original folder has a different name. If an index entry or tracked file was edited outside the extension, inspect Git history, preserve the edits separately and restore a matching record and files together before retrying. Store your own extra notes in a separate file. Treat repository writers as trusted and verify destination paths because index records are unsigned.

## Optional compressed storage

Leave **Compress archive (ZIP)** off for normal GitHub search, rendering and text diffs. Git already compresses objects. Opting in for a review applies only to the current workspace and is independent of the local choice. ZIP files are readable to anyone with access. Their representation may make delta storage less efficient. A smaller upload does not guarantee smaller repository history.

For a matching logical package, both modes use the same index and content hash. An unchanged cross-mode request keeps the existing files, reports the actual paths and writes nothing. A changed archive in the opposite mode is blocked for that index. There is no automatic conversion or deletion. Retain all previously chosen inner formats when updating a ZIP. New partial snapshots have separate keys. The v1 digest includes extension version, annotation, coverage and format evidence, so a change to those inputs can create a new partial snapshot or a reviewable update even when the source text is unchanged.

After confirmation only, the adapter sends the reviewed binary via a Base64 [Git blob](https://docs.github.com/en/rest/git/blobs), checks the returned object ID against the exact bytes and adds its SHA to a single [tree](https://docs.github.com/en/rest/git/trees) with readable metadata and the index. The 12 MiB product limit applies to compressed bytes plus outer metadata before Base64. The ZIP contains the selected transcript files and their metadata. No extra uncompressed transcript is written. Local originals are excluded. API failures can leave unreferenced objects on GitHub. Only a confirmed branch update constitutes publication.

## Publication protocol and limits

- Review reads the exact [branch reference](https://docs.github.com/en/rest/git/refs), its commit and individual [Git trees](https://docs.github.com/en/rest/git/trees) needed for the destination and index. It reads an existing index [blob](https://docs.github.com/en/rest/git/blobs), never the entire archive collection. This avoids the [1,000-entry directory limit](https://docs.github.com/en/rest/repos/contents#get-repository-content) of the Contents API. Truncated listings and ambiguous case or Unicode matches stop the operation.
- The extension rejects hidden folders including `.github`, traversal, symlinks, submodules, reserved names, and paths outside the root. Use at most ten components for root and destination combined. Each must fit in 220 UTF-8 bytes. Use NFC letters, marks, join controls, numbers, spaces, underscores, parentheses, hyphens, plus signs and internal periods. Leading and trailing spaces or periods are blocked. The `archive-index` directory is reserved.
- An unchanged package hash and matching tracked Git objects skip all writes. Export time alone does not affect the package hash. On change, the adapter creates one tree with the current tree as its base, creates a [single-parent commit](https://docs.github.com/en/rest/git/commits), then updates the selected branch with `force: false`. It validates the returned ref and commit ID. Links point to the immutable commit.
- Repository identity and private visibility are rechecked before each write. GitHub does not provide an atomic transaction combining these checks with publication. Avoid transfers or visibility changes while exporting. Never make a repository containing private material public.
- The adapter rechecks the head before updating the branch. A competing update permits one retry after checking the new tree and index. Conflicting edits require a fresh review. Non-force updates prevent overwriting divergent work. Avoid concurrent force-pushes or branch recreation.
- Limits are 12 MiB across archive files, 8 MiB per API response, 16 KiB per index record and a 30-second request timeout. Use local downloads for larger data. No attachment binaries, background upload queue or cached conversation copies are required by the destination.

## Recovery and manual acceptance

If a network interruption occurs after transmission, the update may already have succeeded. Check the branch and review again. A matching archive should show as unchanged. For rate limits, wait for the [GitHub retry window](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#handle-rate-limit-errors-appropriately). For an authorization error, check expiration, selected repository, organization approval, permissions and branch rules. Prefer an allowed branch over weakening repository protection.

Automated tests use a stateful fake GitHub API. For a live acceptance check, use a throwaway branch in an authorized private repository and synthetic content only.

1. Connect, choose the test branch and enter a new nested path. Cancel at review and verify the branch did not change.
2. Review and publish both formats. Confirm one commit contains the Markdown, JSON, metadata and index record. Verify metadata checksums against downloaded file bytes.
3. Repeat without changing the source. Confirm no new commit. Reload the extension, reconnect, change just the title and confirm that the original folder is reused.
4. Select a subset and confirm a separate partial path. Verify that the first archive remains untouched.
5. Add an unrelated commit between review and publish. Verify both changes survive. Edit a tracked archive file outside the extension and confirm the next update stops.
6. Disconnect. Verify that GitHub operations require reconnection and that local download still works. Revoke the test token in GitHub settings.
