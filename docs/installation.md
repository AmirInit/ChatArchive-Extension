# Manual installation, updates and rollback

Target a current Chromium-based Vivaldi build. The manifest floor is Chromium 116. The floor is a build target, with no full matrix of historical browser tests. Use only a reviewed source checkout or a trusted [GitHub prerelease](https://github.com/AmirInit/ChatArchive-Extension/releases/tag/v2.2.0) or validated Actions artifact. There are no automated installations or marketplace deployments.

## Prepare a directory

From source, use Node 24, npm and Python 3. Run these commands in the repository.

```sh
npm ci --ignore-scripts
npm run package:extension
(cd artifacts && sha256sum --check chatarchive-2.2.0.zip.sha256)
```

The unpacked directory is `dist/`. The ZIP and its checksum are in `artifacts/`. If using a GitHub Actions download, extract the outer artifact first. In the directory containing the inner package and checksum, run `sha256sum --check chatarchive-2.2.0.zip.sha256`. A digest only confirms correspondence with the checksum. Verify the source and revision independently.

Extract the inner ZIP into an empty, stable directory reserved for the extension. Confirm `manifest.json`, `service-worker.js`, `popup.html`, `workspace.html`, `content.js`, `chunks/` and `assets/` are directly inside. For developers, loading `dist/` directly is convenient. Use a separate stable directory if you intend to switch source branches often.

## Install

1. Open `vivaldi://extensions` or `chrome://extensions`.
2. Enable **Developer Mode** and select **Load unpacked**.
3. Choose that directory. Do not select the ZIP, a versioned parent or the source root.
4. Check the extension name, version and absence of errors. Pin the toolbar action if desired. Open the extension shortcuts page or try `vivaldi://extensions/shortcuts`. Set Quick Archive manually if unassigned. A fresh Vivaldi 8.3 profile left Quick Archive and Copy unassigned. Stop & review from the source tab used Ctrl+Shift+S.
5. On a synthetic test conversation, open Quick Archive and check an edited Unicode title, message order, first/last turns, a code fence and partial selection. Download and inspect both primary formats. The browser may request permission for multiple downloads. Check a printed PDF separately.
6. If desired, run the [GitHub manual acceptance procedure](github-integration.md#recovery-and-manual-acceptance) before trusting the destination with personal material.

## Update safely

**Already loading `dist/` from this checkout?** When a successful build has replaced that directory, finish outstanding reviews and press **Reload** on the existing extension card. Verify 2.2.0. Open the toolbar again on the source tab. If site access expired, refresh that page and try again. Reconnect GitHub only if you use it. A token is intentionally cleared on extension reload. Do not uninstall or add a second copy.

For a downloaded ZIP, follow these steps.

1. Finish or cancel active reviews. Keep the prior verified ZIP, checksum, directory path, extension ID and a private record of non-secret preferences. Read release notes and schema compatibility.
2. Verify and unpack the next package in a staging directory. Close the browser. Move the old directory aside as a backup and put the staged directory at the **same absolute path**. Avoid mixing files from different builds.
3. Reopen the same profile. Use **Reload** on the existing extension card if needed. Avoid removing the extension. Compare ID, version, settings, default profile and history. Reconnect using a fresh session. Test a synthetic export before normal use.
4. To roll back, close the browser, set the new directory aside and restore the old one at the same path. Reopen, reload and verify ID and preferences again. An older reader may refuse newer settings or schemas. Keep original archives and use a compatible reader. Do not downgrade data in place.

## Identity and migration

This build uses a stable unpacked directory and no hardcoded signing material. Chromium documents a [manifest public key](https://developer.chrome.com/docs/extensions/reference/manifest/key) for fixed development IDs. Adding a key later can change existing IDs. No fixed ID or cross-directory persistence is promised. Use the same profile and path. Browser-managed storage can be lost on uninstall, profile cleanup or ID changes.

Settings v2 imports supported format, metadata flag, filename template and message limit from legacy flat keys. The old scroll delay and panel layout do not apply. Unknown settings versions fail closed. Archive v1 is independent of extension version. Isolated Chromium tests cover a restart, a simulated version bump at one path, and the Developer Mode Reload control followed by capture from a previously opened tab. A Vivaldi GUI update, rollback, migration from a different extension ID and existing real-world profiles remain manual checks. [Session storage](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session) is intentionally transient.
