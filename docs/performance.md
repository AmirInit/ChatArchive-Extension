# Performance and resource budget

Measured with synthetic data on Linux, 2026-12-12. These measurements cover different workloads. Do not extrapolate them to a signed-in session or 3,000 real open tabs.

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
