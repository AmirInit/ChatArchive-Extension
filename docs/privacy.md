# Privacy and data handling

ChatArchive has no developer-operated backend, tracking, ads, scheduled uploads or required model service. Capture starts on a user action for the selected tab. No history enumeration, cross-tab broadcast, provider-wide backup or automatic account discovery runs in the background.

| Operation | Data and destination | Retention |
| --- | --- | --- |
| Read a conversation | The injected script reads the page, including visible text and embedded state. ChatGPT, Claude and DeepSeek can make same-origin requests using the current provider session. Scrolling can trigger the site's own loading. | Source document and extension workspace memory. Close the workspace to discard an unsaved review. |
| Open ChatGPT export | A temporary worker parses a user-selected conversations JSON file locally, including unrelated records while searching for the current thread. | Only matching transcript fields enter review. No upload or file retention. Keep the original account export private. |
| Review | Parsed turns, titles, annotations and findings stay in the review page. Search and checks run locally. | No transcript database or pending upload queue. Browser process memory, session restoration and OS swap are outside extension control. |
| Local export | Your chosen download directory, clipboard or browser print dialog receives the result. The clipboard shortcut copies without the review screen. | You control files. Clipboard managers, print queues, downloads and synchronized folders may keep copies. |
| GitHub connect and browse | A trusted extension page sends the scoped token and repository requests directly to api.github.com. The API sees the client IP and requested data. | Token in trusted session storage. Disconnect or restart to clear. Revoke separately on GitHub. |
| GitHub review | Reads the branch, relevant trees and the existing index record if present. | No upload of new conversation content during planning. |
| Confirm | GitHub receives the selected content, names, original and edited titles, source link, metadata, notes and commit message. | Git objects can survive a failed publication, removal or history changes. Repository collaborators, apps and workflows may access them. |
| Browser preferences | Non-secret alias, template, theme, formats, limits, repository profiles, branch suggestions, paths, favorites, recent folders and up to 20 commit links and dates. | Local extension storage. Clear history explicitly. Forget removes the selected profile and disconnects its repository. No sync storage. |

Use an unrelated account alias, never a password or email. An alias hash can be guessed. The folder and commit message can reveal a title. Changing the title does not remove the original title from metadata or change an existing path. Private Git hosting is not end-to-end encryption. The optional GitHub API permission can remain after disconnect. Remove it in browser settings if desired.

Full conversation on ChatGPT can read the website session and use its transient authorization value to request the selected thread on the same origin. This also applies to the automatic clipboard shortcut. Choose Read page or Visible messages in the toolbar for DOM-only capture. [Exact request boundaries](structured-research.md)

Source URLs lose their query and fragment. DOM link targets omit credentials, queries and fragments. Text cleaning removes recognized sensitive URL components. Scanning is heuristic and can miss secrets, miss personal data or flag harmless code. Local unredacted copies may contain credentials. Credential redaction is opt-in and does not change the page or a previous download. GitHub publishing blocks remaining recognized patterns. Inspect the result, metadata and path, including any identifiers in the URL path.

**Copy diagnostics** builds a fresh report from allowlisted fields. It can contain the extension version, provider, route category, capture mode, strategy, bounded counts and attempt results, status, elapsed time, document readiness, visibility, a wait flag and a streaming indicator. Titles, conversation text, raw URLs, identifiers, exception messages and cookies are excluded. Copying is manual and uses the system clipboard. Review it before sharing. There are no automatic bug reports. See [security](security.md).
