// Shared by the isolated provider script and the offline export reader.
// Keep the provider's sub-millisecond digits instead of round-tripping them through Date.
(function registerTime(app) {
  app.timestamp = function timestamp(value) {
    if (typeof value !== "string" && typeof value !== "number") return;
    const raw = String(value);
    const epoch = /^(\d{1,10}|\d{13})(?:\.(\d{1,9}))?$/.exec(raw);
    let date;
    let fraction;
    if (epoch) {
      const ms = epoch[1].length === 13;
      const seconds = ms ? epoch[1].slice(0, -3) : epoch[1];
      date = new Date(Number(seconds) * 1000);
      fraction = (ms ? epoch[1].slice(-3) : "") + (epoch[2] || "");
    } else {
      const parts = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)$/i.exec(
        raw
      );
      if (!parts) return;
      const local = parts[1].toUpperCase();
      const parsed = new Date(local + "Z");
      if (!Number.isFinite(parsed.valueOf()) || !parsed.toISOString().startsWith(local)) return;
      date = new Date(local + parts[3].toUpperCase());
      if (
        !Number.isFinite(date.valueOf()) ||
        date.getUTCFullYear() < 0 ||
        date.getUTCFullYear() > 9999
      )
        return;
      fraction = parts[2] || "";
    }
    return date.toISOString().slice(0, 19) + "." + fraction.padEnd(3, "0") + "Z";
  };
})((globalThis.ChatArchive ??= {}));
