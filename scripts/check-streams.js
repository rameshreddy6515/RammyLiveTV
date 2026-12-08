const fs = require("node:fs/promises");
const path = require("node:path");

const SOURCE = process.env.CHECK_SOURCE || "https://tvexplorer.live/project/data/channels.json";
const OUTPUT = process.env.CHECK_OUTPUT || path.join(__dirname, "..", "data", "channels.alive.json");
const CONCURRENCY = Number.parseInt(process.env.CHECK_CONCURRENCY || "80", 10);
const TIMEOUT_MS = Number.parseInt(process.env.CHECK_TIMEOUT_MS || "10000", 10);
const MEDIA_TYPES = /video|audio|mpegurl|dash\+xml|octet-stream|mp2t/i;

async function probe(url, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { headers, signal: controller.signal, redirect: "follow" });
    if (!response.ok) return { ok: false };
    const type = response.headers.get("content-type") || "";
    const reader = response.body.getReader();
    let text = "";
    let bytes = 0;
    while (bytes < 16384) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      text += Buffer.from(value).toString("utf8");
      if (text.startsWith("#EXTM3U") === false && bytes > 0) break;
    }
    controller.abort();
    return { ok: bytes > 0, type, text, finalUrl: response.url };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

async function isAlive(url, referrer, userAgent) {
  const headers = { "User-Agent": userAgent || "Mozilla/5.0", Accept: "*/*" };
  if (referrer) headers.Referer = referrer;

  const first = await probe(url, headers);
  if (!first.ok) return false;
  if (!first.text.startsWith("#EXTM3U")) return MEDIA_TYPES.test(first.type);

  const variant = first.text.split(/\r?\n/).map((line) => line.trim())
    .find((line) => line && !line.startsWith("#"));
  if (!variant) return first.text.includes("#EXT-X-");
  const second = await probe(new URL(variant, first.finalUrl).toString(), headers);
  return second.ok;
}

async function main() {
  const response = await fetch(SOURCE, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Source returned HTTP ${response.status}`);
  const data = await response.json();

  const jobs = [];
  for (const [key, entry] of Object.entries(data)) {
    (entry[5] || []).forEach((source, index) => jobs.push({ key, index, source }));
  }
  console.log(`Checking ${jobs.length} streams from ${Object.keys(data).length} channels (concurrency ${CONCURRENCY})`);

  const alive = new Set();
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      const [, url, referrer, userAgent] = job.source;
      if (await isAlive(url, referrer, userAgent)) alive.add(`${job.key}#${job.index}`);
      if (++done % 500 === 0) console.log(`  ${done}/${jobs.length} checked, ${alive.size} alive`);
    }
  }));

  const result = {};
  for (const [key, entry] of Object.entries(data)) {
    const sources = (entry[5] || []).filter((_, index) => alive.has(`${key}#${index}`));
    if (sources.length) result[key] = [...entry.slice(0, 5), sources, ...entry.slice(6)];
  }

  await fs.mkdir(path.dirname(OUTPUT), { recursive: true });
  await fs.writeFile(OUTPUT, JSON.stringify(result));
  console.log(`Streams alive: ${alive.size}/${jobs.length}`);
  console.log(`Channels alive: ${Object.keys(result).length}/${Object.keys(data).length}`);
  console.log(`Wrote ${OUTPUT}`);
}

main().catch((error) => {
  console.error(`Check failed: ${error.message}`);
  process.exit(1);
});
