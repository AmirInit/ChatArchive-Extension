import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import test from "node:test";
import { zipFiles } from "../src/archive/zip.ts";

// Cross-check with a separate decoder and the digest of each original file.
// Only locally generated fixtures reach Python. No entries are written to disk.
function independentCheck(archive: Uint8Array, originals: Record<string, string | Uint8Array>) {
  const script = `
import hashlib, io, json, stat, sys, zipfile
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
    assert z.testzip() is None
    entries = z.infolist()
    assert len(entries) == len(set(z.namelist()))
    for entry in entries:
        assert entry.compress_type == zipfile.ZIP_DEFLATED
        assert entry.flag_bits == 0x800
        assert entry.date_time == (1980, 1, 1, 0, 0, 0)
        assert not entry.is_dir() and not stat.S_ISLNK(entry.external_attr >> 16)
    print(json.dumps({entry.filename: hashlib.sha256(z.read(entry)).hexdigest() for entry in entries}))
`;
  const result = spawnSync("python3", ["-I", "-c", script], { input: archive });
  assert.equal(result.status, 0, result.stderr.toString());
  assert.deepEqual(
    JSON.parse(result.stdout.toString()),
    Object.fromEntries(
      Object.entries(originals).map(([name, data]) => [
        name,
        createHash("sha256").update(data).digest("hex")
      ])
    )
  );
}

test("ZIP round trips Unicode paths, Writing Blocks, CRLF, astral chunk boundaries, empty and binary files", async () => {
  const writing =
    "a".repeat(16383) +
    "📜 سند\r\n\x60\x60\x60\x60markdown\r\n\x60\x60\x60js\r\n  let n = 0\r\n\x60\x60\x60\r\n\x60\x60\x60\x60\r\n";
  const bytes = Uint8Array.from({ length: 184343 }, (_, i) => i & 255);
  const files = {
    "گفت‌وگو ۱.md": writing,
    "conversation.json": JSON.stringify({ text: writing }),
    "metadata.json": "{}\n",
    "attachments/نمودار 📖.bin": bytes.subarray(55, 169972),
    "attachments/empty.txt": ""
  };
  const zip = await zipFiles(files);
  independentCheck(zip, files);
  assert.deepEqual(zip, await zipFiles(Object.fromEntries(Object.entries(files).reverse())));
});

test("3,000 large mixed-language messages compress and verify in bounded chunks", async () => {
  const files = {
    "conversation.md": Array.from(
      { length: 3000 },
      (_, i) =>
        "## Message " + i + " · متن نمونه\n\n" + "A long technical prompt. نمونه‌سازی ".repeat(20)
    ).join("\n\n")
  };
  const size = Buffer.byteLength(files["conversation.md"]);
  const markers: number[] = [];
  const zip = await zipFiles(files, {
    progress(done, total) {
      assert.equal(total, size);
      assert.ok(done >= (markers.at(-1) ?? 0) && done <= total);
      markers.push(done);
    }
  });
  assert.equal(markers[0], 0);
  assert.ok(markers.length > 10);
  assert.equal(markers.at(-1), size);
  assert.ok(zip.length < size / 2);
  independentCheck(zip, files);
});

test("abort stops ZIP creation before work, during compression and during verification", async () => {
  const files = { "conversation.json": "x".repeat(2 ** 20) };
  for (const fraction of [-1, 0.1, 0.75]) {
    const controller = new AbortController();
    let last = -1;
    if (fraction < 0) controller.abort();
    await assert.rejects(
      zipFiles(files, {
        signal: controller.signal,
        progress(done, total) {
          assert.ok(!controller.signal.aborted);
          last = done;
          if (done >= total * fraction) controller.abort();
        }
      }),
      { name: "AbortError" }
    );
    assert.ok(last < files["conversation.json"].length);
  }
  independentCheck(await zipFiles(files), files);
});

test("byte comparison rejects binary input changed after the first chunk was compressed", async () => {
  const input = new Uint8Array(1 << 20);
  await assert.rejects(
    zipFiles(
      { "attachments/test.bin": input },
      {
        progress(done) {
          if (done > 131072) input[0] = 127;
        }
      }
    ),
    /verification/
  );
});

test("ZIP fails closed on unsafe, ambiguous, device and invalid Unicode filenames", async () => {
  for (const name of [
    "",
    "/",
    "../private",
    "attachments/../bad",
    "attachments/..",
    "attachments/",
    "folder/item",
    "attachments/a/b",
    "attachments\\bad",
    "/tmp/file",
    "CON.txt",
    "nul",
    "LPT¹.md",
    "C:temp",
    ".git",
    "hidden.",
    "a\u0000b",
    "a\u202eb.txt",
    "a\ud800b",
    "x／y",
    "ب".repeat(128)
  ]) {
    await assert.rejects(zipFiles({ [name]: "x" }), /Unsafe/);
  }
  await assert.rejects(zipFiles({ "a.md": "", "A.MD": "" }), /duplicate/);
  await assert.rejects(zipFiles({ é: "", "e\u0301": "" }), /duplicate/);
});

test("ZIP entry count and combined input budget are enforced before compression", async () => {
  await assert.rejects(zipFiles({}), /128/);
  const many = Object.fromEntries(Array.from({ length: 129 }, (_, i) => [i, "a"]));
  await assert.rejects(zipFiles(many), /128/);
  const large = new Uint8Array(1024 * 1024);
  const repeated = Object.fromEntries(Array.from({ length: 97 }, (_, i) => [i, large]));
  await assert.rejects(zipFiles(repeated), /96 MiB/);
});
