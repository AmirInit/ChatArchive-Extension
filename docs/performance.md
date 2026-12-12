# Performance and resource budget

Measured with synthetic data on Linux, 2026-12-12. These measurements cover different workloads. Do not extrapolate them to a signed-in session or 3,000 real open tabs.

## 2.4.0 export sizes and cost

Run `node --experimental-strip-types --expose-gc scripts/benchmark-compression.mjs` with Node 26.15.0. This deterministic synthetic workload contains 56 turns, eight prompts, Persian and English text and 16 relatively large tool outputs. The fixed-size sample uses a UTF-8 prefix. Other rows include the relevant metadata file. Each median covers three trials after one warm-up, excluding initial normalization. Timings include native compression and decompressed-byte comparison.

| Input | Original bytes | ZIP bytes | Saved | Median |
| --- | ---: | ---: | ---: | ---: |
| Markdown sample only | 559,855 | 122,503 | 78.1% | 27.8 ms |
| Markdown and metadata | 602,775 | 132,143 | 78.1% | 29.5 ms |
| Markdown, JSON and metadata | 1,226,416 | 265,426 | 78.4% | 52.4 ms |
| Same formats with 40 selected conversation turns | 317,054 | 58,321 | 81.6% | 15.3 ms |

Filtering changes the content and produces a partial archive. Compression alone preserves the export bytes. The sample deliberately contains repeated vocabulary. Expect less benefit from encrypted or already compressed content. An independent offline Vivaldi smoke test with eight 4,000-line prompts and highly repetitive tool data produced 182,113 ZIP bytes from 3,307,424 input bytes. This ad hoc run also checked all 56 message texts, tool selection and document recovery against independent expected strings.

Three alternating runs of the mounted 3,000-message benchmark on the previous tag and current build, using the commands below and identical dependencies, gave these medians. The measured heap delta covers extraction only. It cannot establish peak ZIP memory. No real account data or existing browser tabs were involved.

| Measurement | 2.3.0 | 2.4.0 |
| --- | ---: | ---: |
| jsdom extraction, ms | 398 | 422 |
| Serialization, ms | 4 | 3 |
| Sampled heap delta, bytes | 22,415,792 | 22,470,576 |
| After collection, bytes | 75,490,656 | 75,485,072 |
| Chromium Quick Archive to summary, ms | 2,425 | 2,407 |

The Chromium samples were 3,365 / 2,413 / 2,425 and 2,406 / 2,424 / 2,407 ms. Treat small differences as run-to-run variation. The unpacked extension totals 262,281 bytes across 18 files, with 117,860 bytes in the targeted content bundle. ZIP creation runs only on explicit request in the review page. See [memory limits](zip-format.md#resource-and-integrity-boundaries).

## 2.3.0 document and diagnostics comparison

Three alternating fresh runs of v2.2.0 and 2.3.0 on the same host, Node 26.15.0 and dependencies. Use the commands below with the 2.3 script. Both returned 3,000 rows and 3,280,891 serialized bytes. Medians follow.

| Measurement | 2.2.0 | 2.3.0 |
| --- | ---: | ---: |
| jsdom extraction, ms | 296 | 374 |
| Serialization, ms | 3 | 3 |
| Heap before extraction, bytes | 156,097,752 | 156,180,496 |
| Heap delta before collection, bytes | 34,896,656 | 22,512,272 |
| Heap after collection, bytes | 78,953,224 | 75,493,200 |
| Chromium Quick Archive to summary, ms | 2,462 | 2,344 |

The richer reader costs an extra 78 ms in the synthetic parser. Chromium times were 2,408 / 2,495 / 2,462 and 2,339 / 2,389 / 2,344 ms. These are local observations with scheduler and collector variation. Heap delta measures a sample, not the peak. The synthetic mounted list does not exercise unresolved-editor waits or provider latency. A pending document can add up to three 600 ms waits across a traversal. The 18-file unpacked build totals 228,863 bytes, including 108,936 bytes of on-demand content code. No new permissions or idle tasks.

## 2.2.0 history and memory investigation

On Linux with Node 26.15.0, alternate three fresh processes per revision with the same dependencies. Run the **2.2** script from each worktree using `node --expose-gc /absolute/path/to/2.2/scripts/benchmark-extraction.cjs 3000`. The project is resolved from the working directory. Revisions were `3629a6f`, `v2.1.0` and the 2.2.0 candidate. Each returned 3,000 rows and 3,280,891 serialized bytes. Medians follow.

| Same jsdom workload | 2.0.0 | 2.1.0 | 2.2.0 |
| --- | ---: | ---: | ---: |
| Synchronous extraction | 366 ms | 292 ms | 295 ms |
| JSON serialization | 3 ms | 3 ms | 3 ms |
| Initial heap after fixture setup and GC | 155,993,792 B | 156,033,200 B | 156,088,920 B |
| Heap delta before serialization | +28,314,272 B | +39,829,120 B | +34,982,112 B |
| Absolute heap after serialization and a second GC | 80,994,128 B | 78,995,216 B | 78,957,120 B |

The second collection runs while the fixture, rows and serialized string are still reachable. It can reclaim allocations from fixture construction as well as extraction. The larger pre-serialization delta in 2.1 did not correspond to a larger post-collection heap. Selector matching, wrapper classification and intermediate text operations allocate short-lived objects. This experiment cannot attribute the increase to a single allocation site or establish peak memory. The new scanner creates per-window anchors only during scroll recovery, shares visibility checks within a batch and skips unchanged windows via scoped observation. Its pre-serialization delta fell 12.2% from 2.1, remaining above 2.0.

In another three alternating runs with built Chromium packages, `npm run test:e2e -- -g '3,000-message DOM'` measured **897 ms** (897, 839, 908) for 2.1 and **2,410 ms** (3,445, 2,351, 2,410) for 2.2 from Quick Archive to observed count. The DOM fallback now waits for older history, samples overlapping positions and validates each transfer. This costs about 1.5 s at the median on an already mounted page. The earlier shortcut lost history. Optimize the wait only with independent start evidence. The test blocks external network access and measures no live provider response time.

A mocked scoped ChatGPT detail capture made two GETs, one session and one detail. A selected local export required no provider requests. The [request budgets](structured-research.md) cap pagination. There are no new idle jobs. The 18-file build totals 193,538 bytes including the 86,507-byte content bundle and single-use local reader. The uncompressed ZIP is 195,542 bytes.

## 2.1.0 compared with 2.0.0

Three alternating runs per revision on Linux with Node 26.15.0 and the same installed dependencies. Use `git archive 3629a6f` for 2.0.0 in a separate temporary directory, install the pinned dependencies and build both revisions. Alternate the benchmark below and `npm run test:e2e -- -g '3,000-message DOM'` in the two checkouts. Each run starts a new process. Values below are medians, with individual timings in parentheses.

| Synthetic workload | 2.0.0 | 2.1.0 |
| --- | ---: | ---: |
| 3,000 jsdom turns, extraction | 429 ms (438, 367, 429) | 311 ms (304, 318, 311) |
| JSON serialization | 4 ms (4, 3, 4) | 3 ms (4, 3, 3) |
| Heap delta at end of extraction | +28,282,320 B | +39,766,840 B |
| Serialized bytes | 3,280,891 | 3,280,891 |
| Chromium Quick Archive to observed count | 915 ms (915, 928, 915) | 891 ms (891, 899, 855) |

Selector grouping and shared ancestor checks keep a single ordered traversal across layouts. The new reader accepts more role markers and checks inactive variants. The larger transient heap delta warrants profiling. These samples do not establish peak memory or a reliable browser speedup. Test timing includes Playwright scheduling. A 3,000-turn list with an ordinal gap can otherwise produce repeated batches. An unchanged partial window now checks content, roles and anchors before taking the static-list path.

An empty automatic capture adds one scoped mutation observer for up to three seconds, one wait event and at most one re-read. No second provider request is made by this retry. Activation uses targeted workspace and source lookups outside the transport test. New background work at idle is zero by design. Idle browser CPU was not measured.

The 2.1.0 unpacked build contains 16 files totaling 127,130 bytes. The content bundle is 49,822 bytes and the uncompressed ZIP is 128,900 bytes. No new runtime dependency was added.

## Earlier measurements for 2.0.0

Run `node --expose-gc scripts/benchmark-extraction.cjs 3000` with Node 26.15.0. It mounts 3,000 ChatGPT-style DOM turns in jsdom, each containing an index and 1,024 ASCII characters. After explicit GC it measures synchronous `pickBestExtraction`, then JSON serialization of the extracted messages. The baseline uses the same benchmark with the adapter sources at `078cd23`. The lockfile changed between runs. To repeat the baseline, export that commit into a temporary directory, copy in the current benchmark script, install the old lockfile with scripts disabled and run the same command.

| Single observed run | Extract | Serialize | Heap change during extraction | Serialized bytes |
| --- | ---: | ---: | ---: | ---: |
| Upstream | 1,129 ms | 4 ms | +110,586,856 B | 3,280,891 |
| 2.0.0 | 392 ms | 4 ms | +28,554,304 B | 3,280,891 |

Node heap deltas are post-minus-pre, **not peak memory**. Runtime, GC, jsdom and background load affect results. No scrolling, I/O or transport is included. The implementation walks matched nodes in order, reads text without cloning live DOM and avoids constructing a concatenated copy of all candidate strategies.

The Playwright long-conversation test uses a different, mounted DOM of 3,000 short bilingual turns. On a clean checkout with Chromium 153 the interval from Quick Archive click to Playwright observing the rendered count was **853 ms** in one run. The corresponding [CI run](https://github.com/AmirInit/ChatArchive-Extension/actions/runs/49004246192) observed 920 ms. Both include automation waits. Only 30 preview articles were mounted. The test navigated to the next page, searched for the last turn and checked all 3,000 indices and texts in the downloaded JSON. A separate unit test normalizes and packages 5,000 turns containing 1 KiB each.

## Many tabs

Run `node --experimental-strip-types --test tests/capture-transport.test.js`. For 3,000 small messages in 12 mocked chunks the test counted the same work in both scenarios.

| Simulated tabs | Targeted lookups | Injections | Connections | Sent | Received | Disconnects |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 1 | 1 | 13 | 14 | 1 |
| 3,000 | 1 | 1 | 1 | 13 | 14 | 1 |

The mock includes one progress event. Real transfers vary by byte size and duration. No enumeration or broadcast API is provided to this test. The popup adds a current-window active-tab query. There are no manifest content scripts, idle timers, startup tab scans or all-tab subscriptions. The service worker listens to commands. Listeners in an injected source document can remain dormant until navigation, with capture ports and timers closed. A separate Playwright case stops the MV3 worker through CDP while a synthetic provider response is pending. The workspace completes the capture after the response arrives. Idle CPU, whole-browser memory and real high-tab-count behavior remain unmeasured.

## Package and network

The original 105,643-byte output omitted required files. The 2.0.0 unpacked build contains 16 files totaling 112,412 bytes including icons and licenses. The content script shrank from 55,143 to 41,976 bytes. The deterministic ZIP is 114,182 bytes with no compression. The original 36,470-byte ZIP was compressed and incomplete.

The [documented caps](provider-support.md#large-threads-and-regression-checks) bound turns, transfer and traversal. State discovery limits script text, but provider JSON parsing, serialization, hashing and local downloads can still create several temporary copies. Preview search is debounced. DOM traversal yields on large windows. Exact Git trees are read per path and cached per snapshot. [Destination tests](../tests/github.test.ts) verify zero writes for unchanged archives, one tree, one commit and one reference update in the normal changed case. GitHub publication has a 12 MiB archive-file limit.

Next measure peak memory, event-loop stalls and scroll completeness on larger loaded and virtualized pages. Consider streaming local JSONL or incremental hashing before increasing caps.
