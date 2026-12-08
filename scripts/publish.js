const url = process.argv[2];
if (!url || !/^https:\/\/.+\/manifest\.json$/.test(url)) {
  console.error("Usage: npm run publish:stremio -- https://your-domain/manifest.json");
  process.exit(1);
}

(async () => {
  const manifestResponse = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!manifestResponse.ok) throw new Error(`Manifest returned HTTP ${manifestResponse.status}`);
  const manifest = await manifestResponse.json();
  console.log(`Publishing "${manifest.name}" v${manifest.version} from ${url}`);

  const response = await fetch("https://api.strem.io/api/addonPublish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transportUrl: url, transportName: "http" }),
    signal: AbortSignal.timeout(30000)
  });
  const body = await response.json();
  if (body.error) throw new Error(typeof body.error === "string" ? body.error : JSON.stringify(body.error));
  console.log("Published:", JSON.stringify(body.result));
})().catch((error) => {
  console.error(`Publish failed: ${error.message}`);
  process.exit(1);
});
