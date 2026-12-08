const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const { createAddon, manifest, parseSkip } = require("../src/addon");
const { createProvider } = require("../src/provider");

test("manifest advertises catalogs, metadata, and streams", () => {
  assert.deepEqual(manifest.types, ["movie", "series", "tv"]);
  assert.ok(manifest.resources.includes("catalog"));
  assert.ok(manifest.resources.some((resource) => resource.name === "meta"));
  assert.ok(manifest.resources.some((resource) => resource.name === "stream"));
  assert.ok(manifest.catalogs.some((catalog) => catalog.type === "tv" && catalog.id === "live-channels"));
});

test("demo provider supplies catalog, metadata, and direct streams", async () => {
  const addon = createAddon(createProvider({}));
  const catalog = await addon.handle({
    resource: "catalog",
    type: "movie",
    id: "remote-movies",
    extra: {}
  });
  assert.equal(catalog.metas.length, 2);
  assert.equal(catalog.metas[0].id, "rma:big-buck-bunny");

  const metadata = await addon.handle({
    resource: "meta",
    type: "movie",
    id: "rma:big-buck-bunny"
  });
  assert.equal(metadata.meta.name, "Big Buck Bunny");

  const streams = await addon.handle({
    resource: "stream",
    type: "movie",
    id: "rma:big-buck-bunny"
  });
  assert.match(streams.streams[0].url, /^https:\/\//);
});

test("catalog search and pagination are applied to demo items", async () => {
  const addon = createAddon(createProvider({}));
  const search = await addon.handle({
    resource: "catalog",
    type: "movie",
    id: "remote-movies",
    extra: { search: "sintel" }
  });
  assert.deepEqual(search.metas.map((item) => item.name), ["Sintel (Trailer)"]);

  const genre = await addon.handle({
    resource: "catalog",
    type: "movie",
    id: "remote-movies",
    extra: { genre: "comedy" }
  });
  assert.deepEqual(genre.metas.map((item) => item.name), ["Big Buck Bunny"]);

  assert.equal(parseSkip("-1"), 0);
  assert.equal(parseSkip("150"), 150);
  assert.equal(parseSkip("999999"), 100000);
});

test("remote provider maps API items and sends stream requests", async (t) => {
  const received = [];
  const api = http.createServer((request, response) => {
    received.push(request.url);
    response.setHeader("Content-Type", "application/json");
    if (request.url.startsWith("/items?")) {
      response.end(JSON.stringify({
        items: [{ id: "movie-42", title: "Remote Example", type: "movie", year: 2024 }]
      }));
    } else if (request.url === "/items/movie-42") {
      response.end(JSON.stringify({ item: { id: "movie-42", title: "Remote Example", type: "movie" } }));
    } else if (request.url === "/streams/movie-42") {
      response.end(JSON.stringify({ streams: [{ url: "https://media.example/movie.mp4", name: "1080p" }] }));
    } else {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: "not found" }));
    }
  });
  await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => api.close(resolve)));

  const address = api.address();
  const provider = createProvider({
    REMOTE_API_URL: `http://127.0.0.1:${address.port}`,
    REMOTE_API_TOKEN: "test-token"
  });
  const addon = createAddon(provider);

  const items = await provider.getItems({ type: "movie", search: "remote", skip: 20, limit: 100 });
  assert.equal(items[0].id, "rma:movie-42");
  assert.equal(items[0].releaseInfo, "2024");
  assert.match(received[0], /type=movie/);
  assert.match(received[0], /search=remote/);
  assert.match(received[0], /skip=20/);

  const meta = await addon.handle({
    resource: "meta",
    type: "movie",
    id: "rma:movie-42"
  });
  assert.equal(meta.meta.name, "Remote Example");

  const streams = await addon.handle({
    resource: "stream",
    type: "movie",
    id: "rma:movie-42"
  });
  assert.equal(streams.streams[0].name, "1080p");
  assert.match(received[2], /\/streams\/movie-42$/);
});

test("M3U playlist provides searchable live TV catalog, metadata, and streams", async (t) => {
  let playlistRequests = 0;
  let authorization;
  const playlist = [
    "#EXTM3U",
    '#EXTINF:-1 tvg-id="news.one" tvg-name="News One" tvg-logo="https://img.example/news.png" group-title="News",News One HD',
    "https://stream.example/news/index.m3u8",
    '#EXTINF:-1 tvg-id="news.one" group-title="News",News One SD',
    "https://stream.example/news/low.m3u8",
    '#EXTINF:-1 group-title="Sports",Sports Channel',
    "https://stream.example/sports/index.m3u8",
    ""
  ].join("\n");
  const server = http.createServer((request, response) => {
    playlistRequests += 1;
    authorization = request.headers.authorization;
    response.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    response.end(playlist);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const provider = createProvider({
    LIVE_TV_M3U_URL: `http://127.0.0.1:${server.address().port}/channels.m3u`,
    LIVE_TV_M3U_TOKEN: "playlist-secret",
    LIVE_TV_CACHE_SECONDS: "300"
  });
  const addon = createAddon(provider);

  const catalog = await addon.handle({
    resource: "catalog",
    type: "tv",
    id: "live-channels",
    extra: {}
  });
  assert.equal(catalog.metas.length, 2);
  assert.equal(catalog.metas[0].name, "News One HD");
  assert.equal(catalog.metas[0].genres[0], "News");
  assert.match(catalog.metas[0].id, /^rma:tv:/);

  const filtered = await addon.handle({
    resource: "catalog",
    type: "tv",
    id: "live-channels",
    extra: { search: "sports", genre: "Sports" }
  });
  assert.deepEqual(filtered.metas.map((channel) => channel.name), ["Sports Channel"]);

  const id = catalog.metas[0].id;
  const meta = await addon.handle({ resource: "meta", type: "tv", id });
  assert.equal(meta.meta.behaviorHints.isLive, true);
  assert.equal(meta.meta.poster, "https://img.example/news.png");

  const streams = await addon.handle({ resource: "stream", type: "tv", id });
  assert.equal(streams.streams.length, 2);
  assert.equal(streams.streams[0].url, "https://stream.example/news/index.m3u8");
  assert.equal(playlistRequests, 1);
  assert.equal(authorization, "Bearer playlist-secret");
});

test("TV Explorer channel data provides categorized channels with multiple qualities", async (t) => {
  const data = {
    "News1.us.SD": ["News One", "https://img.example/n.png", 1, "US", "eng",
      [["720p", "https://s.example/a.m3u8", "", ""], ["480p", "https://s.example/b.m3u8", "https://ref.example/", "UA/1"]], 0],
    "Broken.xx": ["No Streams", "", 0, "XX", "", [], 0]
  };
  const server = http.createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(data));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const addon = createAddon(createProvider({
    LIVE_TV_TVEXPLORER_URL: `http://127.0.0.1:${server.address().port}/channels.json`
  }));
  const catalog = await addon.handle({ resource: "catalog", type: "tv", id: "live-channels", extra: { genre: "News" } });
  assert.equal(catalog.metas.length, 1);
  assert.equal(catalog.metas[0].id, "rma:tv:News1.us.SD");
  assert.ok(catalog.metas[0].genres.includes("United States"));

  const byCountry = await addon.handle({ resource: "catalog", type: "tv", id: "live-channels", extra: { search: "united states" } });
  assert.equal(byCountry.metas.length, 1);

  const streams = await addon.handle({ resource: "stream", type: "tv", id: "rma:tv:News1.us.SD" });
  assert.equal(streams.streams.length, 2);
  assert.equal(streams.streams[0].name, "News One (720p)");
  assert.equal(streams.streams[1].behaviorHints.proxyHeaders.request.Referer, "https://ref.example/");
});

test("demo-backed addon advertises only Live TV publicly", () => {
  const addon = createAddon(createProvider({}));
  assert.deepEqual(addon.manifest.types, ["tv"]);
  assert.deepEqual(addon.manifest.catalogs.map((catalog) => catalog.id), ["live-channels"]);
});
