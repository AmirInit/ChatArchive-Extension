# ChatArchive Extension

<img src="assets/mark.svg" width="72" alt="ChatArchive">

Keep a readable copy of an AI conversation on your device or commit it to a private GitHub repository. Inspect the captured turns, edit the title, select excerpts and check the archive paths before anything is published. The files work independently of the extension.

**2.0.0 manual installation candidate.** [Install or update](docs/installation.md) · [Connect GitHub](docs/github-integration.md) · [Provider coverage](docs/provider-support.md) · [Verification status](docs/project-status.md)

## Start locally

1. Build with Node 24 and Python 3. Run `npm ci --ignore-scripts` and `npm run package:extension`.
2. Open `vivaldi://extensions`, enable Developer Mode, choose **Load unpacked** and select `dist/`. The repository root contains development inputs and is unsuitable for installation.
3. Open a supported conversation. Click **ChatArchive → Quick Archive** or use **Alt+Shift+A** if assigned. Leave the source and review tabs open.
4. Check the first and last message, capture status and selection. Change the title or add your own project, tags and notes. Choose **This device** and download Markdown, JSON, both files, Obsidian Markdown, text, CSV, offline HTML, a Context Bundle or a print-to-PDF view.

Search filters the preview. Selection buttons apply to the entire capture. **Stop & review** requests a partial result. **Cancel** discards the stream. **Copy diagnostics** returns a short report without conversation text, titles or URLs.

## Optional private GitHub destination

Choose **GitHub · private only**. Configure a repository, approved root and a fine-grained token restricted to that repository. Allow Contents read/write and Metadata read-only. Browse folders or type a new relative path. Save the default destination for future exports. Review the files and commit message, then confirm. No CLI, local server or companion account is required.

The [GitHub guide](docs/github-integration.md) explains reconnection, index recovery, concurrency, protected branches and size limits. A private repo can retain secrets in history. Review every selection. The sensitive-pattern check is heuristic. Redaction applies to the prepared copy.

## What survives

- Markdown for ordinary editors and GitHub, JSON for ordered content and metadata, SHA-256 integrity checks and a recoverable index for GitHub updates.
- Selected branches, partial exports and unverified captures have distinct storage paths. A DOM snapshot is never proof of complete history. File labels do not contain the binary files.
- ChatGPT, Claude, Gemini and Perplexity have synthetic browser coverage. Eleven other adapters have varying fixture coverage. No live service compatibility is implied. See the [matrix](docs/provider-support.md).

There is no telemetry, scheduled upload, all-site script or automatic updater. See [privacy](docs/privacy.md), [security](docs/security.md) and [archive format](docs/archive-format.md).

## Project

Independently maintained under [MIT](LICENSE), based on [Weiykong/ChatArchive](https://github.com/Weiykong/ChatArchive). Original copyright and history are retained. See [notices](THIRD_PARTY_NOTICES.md) and the [pinned reference audit](docs/reference-audit.md).

[Contributing](CONTRIBUTING.md) · [Development](docs/development.md) · [Architecture](docs/architecture.md) · [Measurements](docs/performance.md) · [Roadmap](docs/roadmap.md) · [Changes](CHANGELOG.md)
