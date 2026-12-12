<p align="center">
  <img src="assets/mark.svg" width="72" alt="">
</p>

<h1 align="center">ChatArchive Extension</h1>

<p align="center"><strong>Save AI conversations as Markdown and JSON, locally or in a private GitHub repository.</strong></p>

<p align="center">
  <a href="https://github.com/AmirInit/ChatArchive-Extension/actions/workflows/ci.yml"><img alt="Continuous integration on main" src="https://github.com/AmirInit/ChatArchive-Extension/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="CHANGELOG.md"><img alt="Version 2.4.0 prerelease" src="https://img.shields.io/badge/2.4.0-prerelease-5146b9"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-087965"></a>
</p>

<p align="center">
  <a href="#install-in-vivaldi">Install</a> ·
  <a href="#save-to-a-private-github-repository">Connect GitHub</a> ·
  <a href="docs/provider-support.md">Provider coverage</a> ·
  <a href="docs/installation.md">Update or roll back</a>
</p>

Pick up a project in another assistant, keep a record of technical decisions or save just the replies you want to revisit. ChatArchive lets you inspect the conversation before saving it in files you can read with any text editor.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/workspace-dark.png">
  <img src="docs/images/workspace.png" alt="ChatArchive review workspace with a synthetic conversation about offline maps, message selection and local export options">
</picture>

**Local by default.** The extension runs on demand in the tab you choose. It needs no ChatArchive account or backend, sends no telemetry and works without GitHub.

**New in 2.4** · Save a verified ZIP, see the space saved, include matching originals from disk and choose whether to keep tool output. Read static charts and checklists in Markdown and retain supported source text in JSON. [Release notes](docs/releases/2.4.0.md)

## Install in Vivaldi

1. Download the ZIP and matching `.sha256` file from [the 2.4.0 prerelease](https://github.com/AmirInit/ChatArchive-Extension/releases/tag/v2.4.0), or [build from source](#build-and-test). Check the version and revision before installing.
2. On Linux, run `sha256sum --check chatarchive-2.4.0.zip.sha256` beside the ZIP. Extract the verified package to an empty folder you can keep at a stable path.
3. Open `vivaldi://extensions`, enable **Developer Mode** and select **Load unpacked**. Choose the extracted folder containing `manifest.json`. For a source build, choose `dist/`.
4. Pin ChatArchive to the toolbar. Check **Quick Archive** in `vivaldi://extensions/shortcuts`. Some profiles leave the suggested shortcut unassigned.

**Updates are manual.** Keep the previous package and finish pending exports. Verify the new package, close the browser and replace the unpacked folder at the **same path**. Reload the existing extension card and check its ID and settings. To roll back, restore the previous folder at that path with the browser closed. [Detailed instructions and compatibility notes](docs/installation.md)

## Save your first conversation

1. Open a conversation and choose **ChatArchive → Quick Archive**. Leave **Full conversation · selected branch** selected. Keep the source in front while history loads. You can close the toolbar popup.
2. Open **Capture report & recovery**. Check the first and last messages, their order, the start and branch indicators, and any missing files or document text. Edit the title, select messages and add optional tags, a project or notes.
3. Review any sensitive information. Redaction changes the prepared copy. The scanner can miss secrets and personal details.
4. Choose **This device**, select **Markdown + JSON** and download. Your browser may prompt for the second file.

| What you want to do | Choose |
| --- | --- |
| Read, search and edit the transcript | Markdown or plain text |
| Preserve order, message IDs where available, source and annotations | JSON |
| Hand off selected turns and your own notes to another assistant | Context Bundle, a local Markdown file |
| Use an existing workflow | Obsidian Markdown, offline HTML, CSV or print to PDF |

Markdown carries YAML frontmatter. Its readable information section is optional. JSON preserves supported rich block boundaries, per-message timestamps and model IDs, provider and archive titles, file references and date provenance. An unknown source date stays unknown. [Archive contract](docs/archive-format.md)

A Context Bundle quotes the selected turns. It generates no summary and sends nothing to a model. Review the file before sharing it with another service.

### Choose the scope and storage

- **Full archive** selects every supported captured turn. **Conversation only** selects user and assistant messages. **Include tool outputs** toggles the available tool rows while retaining other selections. The workspace shows the tool text size before packaging. The export records intentional omissions and marks subsets partial.
- **Compress archive (ZIP)** is optional for Markdown, JSON and combined exports. One local download contains your chosen files and `metadata.json`. Watch progress or cancel. The writer decompresses and compares the bytes on this device before offering a download. See [format and limits](docs/zip-format.md).
- **Include local originals** accepts files you choose on disk that match unique attachment references. Choose trusted matching files only. Local ZIPs record provenance and checksums. File contents cannot be redacted. Remote assets are never opened automatically.
- **GitHub** defaults to regular files for reading, searching and diffs. Selecting ZIP separately stores `conversation.zip` alongside readable metadata and the normal index. An unchanged archive keeps its storage mode. An update requires its existing mode. ZIP provides no encryption.

## Inspect the capture

| Provider | Evidence |
| --- | --- |
| ChatGPT, Claude, Gemini, Perplexity | Browser tests with synthetic conversations |
| Copilot, Grok, DeepSeek | DOM fixtures or mocked provider responses |
| HuggingChat, Kimi, Meta AI, Mistral, Phind, Poe, Qwen, You.com | Experimental adapters with limited synthetic coverage |

A signed-in Project test reported **56 of 56 turns and eight Writing Blocks** on 2.3.0. Ten turns had citation gaps. The [2.4 regression test](e2e/extension.spec.ts) uses synthetic data. This version still needs a signed-in check. Provider layouts, lazy loading and hidden turns can change what the extension sees. Review [interactive content and source limitations](docs/interactive.md).

- **Selected branch** covers one path through a conversation. Other answers may exist.
- **Unverified** means the extension could read messages but cannot confirm it found every turn.
- **Partial** marks an excerpt, a limited capture or a detected gap.

[Provider-specific evidence and limits](docs/provider-support.md)

### If older messages or a prompt are missing

**Full conversation** can use a read-only request to the current site with your signed-in session. ChatGPT's website interfaces are undocumented. To skip those requests, choose **Read page** or **Visible messages** in the toolbar before starting. Page scrolling can still trigger the site's own loading.

1. Check that the message limit in Settings is zero. Compare **First message** and **Last message** with the actual conversation. Verify the full Writing Block, including indentation and final lines. A matching count cannot establish document fidelity.
2. Check the retrieval decisions under **Capture report & recovery**. A page-only result can omit dates, model labels and saved documents. Use the affected-turn links, wait for edits to save, then expand the missing content and retry from **Capture report & recovery**. A new review leaves the previous result available for comparison. Missing counts remain unknown without independent evidence.
3. For ChatGPT, another route is **Open ChatGPT export** from the toolbar or review. Request an [official account export](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) if available, extract the ZIP locally and select the conversations JSON file or part with the target thread open. The extension searches that file on your device for the matching ID. Check the export date and selected branch. Never share the account export.

[History regression](docs/history-recovery.md) · [Writing Blocks](docs/rich-recovery.md) · [Request decisions](docs/retrieval-research.md) · [Editor surfaces](docs/writing-dom.md) · [Document payloads](docs/document-research.md)

### If no messages appear

Choose **Back to source**, wait for the conversation to finish loading and expand any hidden turns. Return to the workspace and choose a recovery option.

- **Retry extraction** runs the automatic capture again.
- **Read page** skips provider requests and embedded data. It can scroll to load earlier turns.
- **Visible messages · partial** takes a snapshot of the messages the page currently holds, without scrolling.

<details>
  <summary>See the recovery options</summary>
  <p align="center">
    <img src="docs/images/recovery.png" width="650" alt="The recovery panel after an empty capture, with options to retry, return to the conversation, read the page or capture visible messages">
  </p>
</details>

If the problem persists, inspect **Sanitized diagnostics** before using **Copy diagnostics**. Keep transcripts, account identifiers, URLs and cookies out of issue reports. [How capture failures are investigated](docs/extraction-research.md)

## Save to a private GitHub repository

1. Create a private repository with an initial commit. Choose a branch that allows direct commits.
2. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for **only that repository**. Set **Contents** to **Read and write** and keep **Metadata** at **Read-only**. Leave other permissions off.
3. Choose **GitHub · private only** in the workspace. Open **Connection & access** and enter `owner/repository`, an approved archive root and the token. Select **Connect / test** and grant access to `api.github.com` when prompted.
4. Select a branch. Browse existing folders or type a new path under the root. Bookmark frequent folders or set a default destination.
5. Review the files, paths and commit message. Confirm to publish one commit and follow the returned links. No Git CLI is required.

<p align="center">
  <img src="docs/images/github-review.png" width="580" alt="Dark mode review of a proposed commit to a simulated private repository, with the branch, file paths and editable commit message">
</p>

The screenshots show the running extension with a synthetic conversation. GitHub responses are simulated. Authenticated publication still needs manual verification.

### How an archive stays organized

For example, saving both formats under `conversations/Design` writes a folder and an index record. Identifiers are shortened here.

```text
conversations/
├── Design/
│   └── Offline-maps--9171…-unverified/
│       ├── conversation.md
│       ├── conversation.json
│       └── metadata.json
└── archive-index/
    └── 9171…-unverified.json
```

The index keeps an existing archive at its original path when you change the title. Unchanged exports skip the commit. Partial snapshots stay separate from other captures. A reduced count or loss of previously recorded rich content blocks replacement. For providers without a stable ID, changed content can create a new snapshot.

Keep the index when moving the collection, and store hand edits outside the generated files. Check a downloaded archive folder against its metadata and SHA-256 checksums with `node scripts/verify.mjs /path/to/archive-folder` after installing the development dependencies.

[GitHub configuration and recovery](docs/github-integration.md) · [Archive schema and SHA-256 verification](docs/archive-format.md)

## Privacy and performance

- The extension reads the selected tab. Some adapters request data from that provider using the current session. No all-tab broadcasts, polling or automatic backups run in the background.
- A trusted extension page holds the GitHub token in browser session storage. Reconnect after restart or extension reload. Private Git hosting offers no end-to-end encryption, and sensitive files can persist in Git history.
- The workspace pages long previews. A synthetic browser test checks all 3,000 messages in the downloaded JSON. A separate simulation checks that one tab and 3,000 tabs require the same targeted capture calls. Real high-tab-count resource use remains unmeasured.

[Privacy](docs/privacy.md) · [Threat model](docs/security.md) · [Security reports](SECURITY.md) · [Performance tests](docs/performance.md)

## Build and test

Use Node.js 24, npm and Python 3. Run these commands from the repository root.

```sh
npm run check:version
npm run check:secrets
npm ci --ignore-scripts
npm audit --audit-level=high
npm run lint
npm run typecheck
npm test
npm run package:extension
```

The build produces `dist/` and a versioned ZIP with its checksum in `artifacts/`. For browser tests, use a project-local Chromium download and isolated profiles.

```sh
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers"
node_modules/.bin/playwright install --no-remove --no-shell chromium
npm run test:e2e
```

For maintainers, a new annotated version tag at the tip of `main` triggers the [prerelease workflow](.github/workflows/prerelease.yml). It checks the version, tests the extension and compares two builds before publishing the ZIP and checksum on GitHub. Browser installation stays manual.

[Development and release checks](docs/development.md) · [Architecture](docs/architecture.md) · [Current verification status](docs/project-status.md)

## Roadmap and contributions

Priorities include live verification of long threads, separate branch archives, safe retrieval of file originals and a change preview. See the [roadmap](docs/roadmap.md) and [engineering backlog](docs/improvement-backlog.md). To help repair a provider, contribute a minimal synthetic example with the expected message order. Read the [contribution guide](CONTRIBUTING.md) first.

ChatArchive is independently maintained under the [MIT license](LICENSE). It builds on [Weiykong/ChatArchive](https://github.com/Weiykong/ChatArchive), originally © 2026 Weiyuan Kong. [Third-party notices](THIRD_PARTY_NOTICES.md) · [Reference audit](docs/reference-audit.md)
