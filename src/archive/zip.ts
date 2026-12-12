// Export only. Offsets and lengths used for verification come from this writer,
// never from a ZIP supplied by a user, webpage or destination.
type Input = string | Uint8Array;
type Bytes = Uint8Array<ArrayBuffer>;
interface Options {
  signal?: AbortSignal;
  progress?: (done: number, total: number) => void;
}

const utf8 = new TextEncoder();
const limit = 96 * 1024 * 1024;
const invalid = () => Error("Unsafe or duplicate ZIP filename.");
const tooLarge = () => Error("ZIP export exceeds the 96 MiB input budget. Select fewer messages.");
const mismatch = () => Error("ZIP verification failed. Nothing was saved.");

function safePath(path: string, names: Set<string>) {
  if (path.length > 267) throw invalid();
  const parts = path.split("/");
  if (parts.length > 2 || (parts.length === 2 && parts[0] !== "attachments")) throw invalid();
  const leaf = parts.at(-1)!;
  const normalized = leaf.normalize("NFKC");
  if (
    !normalized ||
    normalized !== normalized.trim() ||
    normalized.startsWith(".") ||
    normalized.endsWith(".") ||
    /[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}<>:"/\\|?*⁄∕∖]/u.test(normalized) ||
    /^(con|prn|aux|nul|com\d|lpt\d) *(?:\.|$)/i.test(normalized) ||
    utf8.encode(leaf).length > 255
  )
    throw invalid();
  const key = path.normalize("NFKC").toUpperCase();
  if (names.has(key) || key === "ATTACHMENTS") throw invalid();
  names.add(key);
  return utf8.encode(path);
}

const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});
function crc32(state: number, bytes: Bytes) {
  for (let i = 0; i < bytes.length; i++) state = (state >>> 8) ^ table[(state ^ bytes[i]!) & 255]!;
  return state;
}

function* chunks(source: Input): Generator<Bytes> {
  if (typeof source !== "string") {
    for (let i = 0; i < source.length; i += 65536)
      yield new Uint8Array(source.subarray(i, i + 65536));
    return;
  }
  for (let i = 0; i < source.length;) {
    let end = Math.min(i + 16384, source.length);
    // Keep an astral character together when encoding successive slices.
    if (end < source.length && /[\uD800-\uDBFF]/.test(source[end - 1]!)) end--;
    yield utf8.encode(source.slice(i, end));
    i = end;
  }
}

function* slices(data: Bytes) {
  // Bound expansion per write to the native verifier, even for repetitive text.
  for (let i = 0; i < data.length; i += 4096) yield data.subarray(i, i + 4096);
}

function stream(parts: Generator<Bytes>, consume: (bytes: Bytes) => Promise<void>) {
  return new ReadableStream<Bytes>({
    async pull(controller) {
      const part = parts.next();
      if (part.done) return controller.close();
      await consume(part.value);
      controller.enqueue(part.value);
    }
  });
}

function header(name: Bytes, crc: number, size: number, packed: number, offset: number) {
  const local = new Uint8Array(30 + name.length);
  const fields = new DataView(local.buffer);
  fields.setUint32(0, 0x04034b50, true);
  fields.setUint16(4, 20, true); // ZIP 2.0
  fields.setUint16(6, 0x800, true); // UTF-8 filenames
  fields.setUint16(8, 8, true); // DEFLATE
  fields.setUint16(12, 33, true); // 1980-01-01 at midnight
  fields.setUint32(14, crc, true);
  fields.setUint32(18, packed, true);
  fields.setUint32(22, size, true);
  fields.setUint16(26, name.length, true);
  local.set(name, 30);

  const central = new Uint8Array(46 + name.length);
  const directory = new DataView(central.buffer);
  directory.setUint32(0, 0x02014b50, true);
  directory.setUint16(4, 20, true);
  central.set(local.subarray(4, 30), 6);
  directory.setUint32(42, offset, true);
  central.set(name, 46);
  return { local, central };
}

async function verify(
  packed: Bytes,
  source: Input,
  size: number,
  checkpoint: (count?: number) => Promise<void>,
  signal?: AbortSignal
) {
  const expected = chunks(source);
  let current = expected.next();
  let pos = 0;
  let received = 0;
  await stream(slices(packed), () => checkpoint())
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .pipeTo(
      new WritableStream<Bytes>({
        async write(bytes) {
          received += bytes.length;
          if (received > size) throw mismatch();
          for (let i = 0; i < bytes.length; i++) {
            if (current.done || current.value[pos++] !== bytes[i]) throw mismatch();
            if (pos === current.value.length) {
              current = expected.next();
              pos = 0;
            }
          }
          await checkpoint(bytes.length);
        }
      }),
      { signal }
    );
  if (received !== size || !current.done) throw mismatch();
}

/** Progress counts source bytes, split equally between writing and verification. */
export async function zipFiles(
  files: Record<string, Input>,
  { signal, progress }: Options = {}
): Promise<Bytes> {
  signal?.throwIfAborted();
  const keys = Object.keys(files).sort();
  if (!keys.length || keys.length > 128) throw Error("ZIP export requires 1 to 128 files.");
  const names = new Set<string>();
  let total = 0;
  let processed = 0;
  let last = 0;
  let nextYield = performance.now() + 10;
  async function checkpoint(count = 0) {
    signal?.throwIfAborted();
    processed += count;
    if (processed - last >= 65536 && processed < total * 2) {
      progress?.(Math.floor(processed / 2), total);
      last = processed;
    }
    if (performance.now() >= nextYield) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      nextYield = performance.now() + 10;
    }
    signal?.throwIfAborted();
  }

  const entries = [];
  for (const key of keys) {
    const name = safePath(key, names);
    const source = files[key]!;
    if (typeof source !== "string" && !(source instanceof Uint8Array))
      throw Error("Invalid ZIP input.");
    if (total + source.length > limit) throw tooLarge();
    let size = 0;
    if (typeof source === "string") {
      for (const part of chunks(source)) {
        size += part.length;
        if (total + size > limit) throw tooLarge();
        await checkpoint();
      }
    } else size = source.length;
    total += size;
    entries.push({ name, source, size });
  }
  progress?.(0, total);
  signal?.throwIfAborted();
  const records = [];
  let offset = 0;
  let directorySize = 0;
  for (const { name, source, size } of entries) {
    let crc = -1;
    let packed = 0;
    const output: Bytes[] = [];
    await stream(chunks(source), async (bytes) => {
      crc = crc32(crc, bytes);
      await checkpoint(bytes.length);
    })
      .pipeThrough(new CompressionStream("deflate-raw"))
      .pipeTo(
        new WritableStream<Bytes>({
          write(bytes) {
            packed += bytes.length;
            if (offset + packed > limit + 1024 * 1024) throw tooLarge();
            output.push(bytes);
          }
        }),
        { signal }
      );
    const { local, central } = header(name, ~crc, size, packed, offset);
    records.push({ source, size, local, central, output, packed });
    offset += local.length + packed;
    directorySize += central.length;
  }

  const zip = new Uint8Array(offset + directorySize + 22);
  const end = new DataView(zip.buffer, zip.length - 22);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, records.length, true);
  end.setUint16(10, records.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  let cursor = 0;
  for (const { source, size, local, central, output, packed } of records) {
    zip.set(central, offset);
    offset += central.length;
    zip.set(local, cursor);
    cursor += local.length;
    const start = cursor;
    for (const part of output) {
      zip.set(part, cursor);
      cursor += part.length;
      await checkpoint();
    }
    output.length = 0;
    if (cursor - start !== packed) throw mismatch();
    await verify(zip.subarray(start, cursor), source, size, checkpoint, signal);
  }
  if (cursor + directorySize !== zip.length - 22) throw mismatch();
  progress?.(total, total);
  signal?.throwIfAborted();
  return zip;
}
