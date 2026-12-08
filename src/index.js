const http = require("node:http");
const { URL } = require("node:url");
const { createAddon } = require("./addon");

const addon = createAddon();
const port = Number.parseInt(process.env.PORT || "7000", 10);

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(body));
}

function parseExtra(segment) {
  const withoutSuffix = segment.replace(/\.json$/, "");
  const params = new URLSearchParams(withoutSuffix.replaceAll("&amp;", "&"));
  return Object.fromEntries(params.entries());
}

const server = http.createServer(async (request, response) => {
  if (request.method === "OPTIONS") {
    sendJson(response, 204, {});
    return;
  }
  if (request.method !== "GET") {
    sendJson(response, 405, { error: "Method not allowed" });
    return;
  }

  let requestUrl;
  let segments;
  try {
    requestUrl = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    segments = requestUrl.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    sendJson(response, 400, { error: "Invalid request URL" });
    return;
  }

  if (requestUrl.pathname === "/" || requestUrl.pathname === "/configure") {
    const installUrl = `stremio://${request.headers.host || `localhost:${port}`}/manifest.json`;
    response.writeHead(200, {
      "Access-Control-Allow-Origin": "*",
      "Content-Type": "text/html; charset=utf-8",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RammyLiveTv</title>
<style>
:root{color-scheme:light;--ink:#18332f;--paper:#f2e9d8;--accent:#d55d3e}
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 80% 15%,#e8b779 0,transparent 30%),linear-gradient(135deg,#f2e9d8,#e6d7bc);color:var(--ink);font-family:Georgia,"Times New Roman",serif;display:grid;place-items:center;padding:24px}
main{max-width:680px;width:100%;padding:clamp(32px,8vw,72px);background:rgba(255,250,240,.75);border:1px solid rgba(24,51,47,.2);box-shadow:16px 16px 0 var(--ink);position:relative}
.eyebrow{font:700 12px/1.2 Arial,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:var(--accent)}
h1{font-size:clamp(44px,9vw,78px);line-height:.92;letter-spacing:-.06em;margin:18px 0}
p{font:17px/1.65 Arial,sans-serif;max-width:48ch}
a.button{display:inline-block;margin-top:18px;background:var(--accent);color:#fff9ed;text-decoration:none;padding:15px 22px;font:700 13px Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase}
.note{font-size:13px;color:#52645d}
</style></head>
<body><main><div class="eyebrow">Stremio addon / 0.1.0</div><h1>Rammy<br>Live TV.</h1>
<p>Free live TV channels from around the world, searchable by name, country, language and category.</p>
<a class="button" href="${installUrl}">Install in Stremio</a>
<p class="note">Manifest: <a href="/manifest.json">/manifest.json</a></p></main></body></html>`);
    return;
  }

  if (requestUrl.pathname === "/health") {
    sendJson(response, 200, {
      status: "ok",
      catalogProvider: addon.provider.isDemo ? "demo" : "remote",
      liveTvPlaylist: addon.provider.hasLiveTv ? "configured" : "not-configured"
    });
    return;
  }

  if (segments.length === 1 && segments[0] === "manifest.json") {
    sendJson(response, 200, addon.manifest);
    return;
  }

  const [resource, type, id, extraSegment] = segments;
  if (!resource || !type || !id || !["catalog", "meta", "stream"].includes(resource)) {
    sendJson(response, 404, { error: "Unknown addon endpoint" });
    return;
  }

  const extra = { ...Object.fromEntries(requestUrl.searchParams.entries()) };
  if (extraSegment) Object.assign(extra, parseExtra(extraSegment));
  const resourceId = extraSegment ? id : id.replace(/\.json$/, "");

  try {
    const result = await addon.handle({ resource, type, id: resourceId, extra });
    sendJson(response, 200, result);
  } catch (error) {
    console.error(`[${resource}] ${error.message}`);
    sendJson(response, 502, { error: "The media source could not be reached." });
  }
});

server.listen(port, "0.0.0.0", () => {
  const host = process.env.PUBLIC_URL || `http://localhost:${port}`;
  console.log(`RammyLiveTv addon is ready: ${host}/manifest.json`);
  console.log(`Movie/series provider: ${addon.provider.isDemo ? "demo data" : "remote JSON API"}`);
  console.log(`Live TV playlist: ${addon.provider.hasLiveTv ? "configured" : "not configured"}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
