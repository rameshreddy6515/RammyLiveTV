const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");

const DEMO_ITEMS = [
  {
    id: "big-buck-bunny",
    type: "movie",
    name: "Big Buck Bunny",
    releaseInfo: "2008",
    description: "A carefree rabbit's quiet day is interrupted by three mischievous rodents.",
    genres: ["Animation", "Comedy"],
    poster: "https://dummyimage.com/300x450/18332f/f2e9d8.png&text=Big+Buck+Bunny",
    background: "https://dummyimage.com/1280x720/18332f/f2e9d8.png&text=Big+Buck+Bunny",
    streams: [
      {
        name: "Open movie",
        url: "https://distribution.bbb3d.renderfarming.net/video/mp4/bbb_sunflower_1080p_30fps_normal.mp4",
        filename: "bbb_sunflower_1080p_30fps_normal.mp4"
      }
    ]
  },
  {
    id: "sintel",
    type: "movie",
    name: "Sintel (Trailer)",
    releaseInfo: "2010",
    description: "A short trailer from the Blender Foundation's open movie Sintel.",
    genres: ["Animation", "Fantasy"],
    poster: "https://dummyimage.com/300x450/3b2522/f2e9d8.png&text=Sintel",
    background: "https://dummyimage.com/1280x720/3b2522/f2e9d8.png&text=Sintel",
    streams: [
      {
        name: "Open movie trailer",
        url: "https://download.blender.org/durian/trailer/sintel_trailer-480p.mp4",
        filename: "sintel_trailer-480p.mp4"
      }
    ]
  }
];

const STREAM_FIELDS = [
  "url",
  "ytId",
  "infoHash",
  "fileIdx",
  "fileMustInclude",
  "nzbUrl",
  "servers",
  "rarUrls",
  "zipUrls",
  "7zipUrls",
  "tgzUrls",
  "tarUrls",
  "name",
  "description",
  "title",
  "subtitles",
  "behaviorHints",
  "filename",
  "externalUrl",
  "sources"
];

function withAddonId(id) {
  const value = String(id ?? "");
  return value.startsWith("rma:") ? value : `rma:${value}`;
}

function withoutAddonId(id) {
  return String(id ?? "").startsWith("rma:") ? String(id).slice(4) : String(id ?? "");
}

function normalizeVideo(video, itemId) {
  const id = video.id ?? `${itemId}:${video.season ?? 1}:${video.episode ?? 1}`;
  return {
    ...video,
    id: withAddonId(id),
    title: video.title ?? video.name ?? "Episode"
  };
}

function normalizeItem(item, requestedType) {
  const sourceId = item.id ?? item._id ?? item.imdb_id;
  if (sourceId == null) {
    throw new Error("Remote item is missing an id");
  }

  const id = withAddonId(sourceId);
  const type = item.type ?? requestedType;
  const name = item.name ?? item.title;
  if (!name) {
    throw new Error(`Remote item ${sourceId} is missing a name or title`);
  }

  const result = {
    id,
    type,
    name,
    poster: item.poster ?? item.posterUrl ??
      "https://dummyimage.com/300x450/18332f/f2e9d8.png&text=No+Poster",
    posterShape: item.posterShape ?? "poster"
  };

  const optionalFields = [
    "background",
    "description",
    "releaseInfo",
    "imdbRating",
    "genres",
    "director",
    "cast",
    "links",
    "trailers"
  ];
  for (const field of optionalFields) {
    if (item[field] != null) result[field] = item[field];
  }
  if (result.releaseInfo == null && item.year != null) {
    result.releaseInfo = String(item.year);
  }
  if (Array.isArray(item.videos)) {
    result.videos = item.videos.map((video) => normalizeVideo(video, id));
  }
  if (Array.isArray(item.streams)) {
    result.streams = item.streams.map(normalizeStream);
  }
  return result;
}

function normalizeStream(stream) {
  const normalized = {};
  for (const field of STREAM_FIELDS) {
    if (stream[field] != null) normalized[field] = stream[field];
  }
  if (!normalized.url && !normalized.ytId && !normalized.infoHash &&
      !normalized.nzbUrl && !normalized.externalUrl) {
    throw new Error("Remote stream does not contain a supported source");
  }
  return normalized;
}

function readRemoteConfig(env) {
  const baseUrl = env.REMOTE_API_URL;
  if (!baseUrl) return null;

  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error("REMOTE_API_URL must be a valid URL");
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error("REMOTE_API_URL must use HTTP(S) and must not include credentials");
  }

  return {
    baseUrl: parsed.toString().replace(/\/+$/, ""),
    itemsPath: env.REMOTE_ITEMS_PATH || "/items",
    streamsPath: env.REMOTE_STREAMS_PATH || "/streams/{id}",
    token: env.REMOTE_API_TOKEN || ""
  };
}

const TV_CATEGORIES = [
  "General", "News", "Religious", "Music", "Entertainment", "Movies", "Sports", "Legislative",
  "Education", "Kids", "Culture", "Shopping", "Documentary", "Lifestyle", "Business", "Action",
  "Comedy", "Drama", "True Crime", "Reality", "Horror & Sci-Fi", "Nature & Outdoors", "Travel",
  "Relaxation"
];

function httpUrl(value, name) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL`);
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error(`${name} must use HTTP(S)`);
  }
  return parsed.toString();
}

function readLiveTvConfig(env) {
  const playlistUrl = env.LIVE_TV_M3U_URL;
  const playlistFile = env.LIVE_TV_M3U_FILE;
  const tvExplorerUrl = env.LIVE_TV_TVEXPLORER_URL;
  if (playlistUrl && playlistFile) {
    throw new Error("Set only one of LIVE_TV_M3U_URL or LIVE_TV_M3U_FILE");
  }
  if (!playlistUrl && !playlistFile && !tvExplorerUrl) return null;

  if (playlistUrl) httpUrl(playlistUrl, "LIVE_TV_M3U_URL");
  if (tvExplorerUrl) httpUrl(tvExplorerUrl, "LIVE_TV_TVEXPLORER_URL");

  const cacheSeconds = Number.parseInt(env.LIVE_TV_CACHE_SECONDS || "300", 10);
  return {
    playlistUrl,
    playlistFile,
    tvExplorerUrl,
    token: env.LIVE_TV_M3U_TOKEN || "",
    cacheMs: Math.max(0, Math.min(Number.isFinite(cacheSeconds) ? cacheSeconds : 300, 3600)) * 1000
  };
}

function displayName(type, code) {
  try {
    return new Intl.DisplayNames(["en"], { type, fallback: "none" }).of(code) || code;
  } catch {
    return code;
  }
}

function parseTvExplorer(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("TV Explorer channel data must be an object keyed by channel id");
  }
  const channels = [];
  for (const [key, entry] of Object.entries(data)) {
    if (!Array.isArray(entry) || !entry[0] || !Array.isArray(entry[5])) continue;
    const [name, logo, categoryIndex, countryCode, languageCodes, sources] = entry;
    const streams = [];
    for (const [quality, url, referrer, userAgent] of sources) {
      if (typeof url !== "string" || !/^https?:\/\//i.test(url)) continue;
      const stream = { url, name: quality ? `${name} (${quality})` : name };
      const request = {};
      if (referrer) request.Referer = referrer;
      if (userAgent) request["User-Agent"] = userAgent;
      if (Object.keys(request).length) {
        stream.behaviorHints = { notWebReady: true, proxyHeaders: { request } };
      }
      streams.push(stream);
    }
    if (!streams.length) continue;

    const category = TV_CATEGORIES[categoryIndex];
    const country = countryCode ? displayName("region", countryCode) : "";
    const languages = String(languageCodes || "").split(",").filter(Boolean)
      .map((code) => displayName("language", code));
    channels.push({
      id: `rma:tv:${key}`,
      type: "tv",
      name,
      poster: logo || "",
      posterShape: "square",
      genres: [category, country].filter(Boolean),
      description: [country, languages.join(", ")].filter(Boolean).join(" | "),
      streams
    });
  }
  return channels;
}

function parseM3u(text) {
  const channels = [];
  const channelsById = new Map();
  let pending = null;

  for (const rawLine of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("#EXTINF:")) {
      const comma = line.indexOf(",");
      const attributesText = comma === -1 ? line : line.slice(0, comma);
      const displayName = comma === -1 ? "" : line.slice(comma + 1).trim();
      const attributes = {};
      const attributePattern = /([A-Za-z0-9_-]+)="([^"]*)"/g;
      for (const match of attributesText.matchAll(attributePattern)) {
        attributes[match[1].toLowerCase()] = match[2];
      }
      pending = { attributes, displayName };
      continue;
    }

    if (line.startsWith("#") || !pending) continue;

    const { attributes, displayName } = pending;
    const name = displayName || attributes["tvg-name"] || attributes["tvg-id"] || "Live channel";
    const group = attributes["group-title"] || "";
    const identity = attributes["tvg-id"]
      ? `id:${attributes["tvg-id"]}`
      : `name:${group}\n${name}`;
    const hash = createHash("sha256").update(identity).digest("hex").slice(0, 20);
    const channelId = `rma:tv:${hash}`;
    let channel = channelsById.get(channelId);
    if (!channel) {
      channel = {
        id: channelId,
        type: "tv",
        name,
        poster: attributes["tvg-logo"] || "",
        posterShape: "square",
        genres: group ? [group] : [],
        streams: []
      };
      channels.push(channel);
      channelsById.set(channelId, channel);
    }
    if (!channel.streams.some((stream) => stream.url === line)) {
      channel.streams.push({
        url: line,
        name: channel.streams.length ? `${channel.name} (${channel.streams.length + 1})` : channel.name
      });
    }
    pending = null;
  }

  return channels;
}

const MAX_PLAYLIST_BYTES = 5 * 1024 * 1024;

async function fetchText(url, headers, label) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}`);
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > MAX_PLAYLIST_BYTES) {
    throw new Error(`${label} exceeded the 5 MiB limit`);
  }
  return text;
}

function createProvider(env = process.env) {
  const remote = readRemoteConfig(env);
  const liveTv = readLiveTvConfig(env);
  let playlistCache = null;
  let playlistRequest = null;

  async function requestJson(url) {
    const headers = { Accept: "application/json" };
    if (remote.token) headers.Authorization = `Bearer ${remote.token}`;
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
      throw new Error(`Remote API returned HTTP ${response.status}`);
    }
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > 2 * 1024 * 1024) {
      throw new Error("Remote API response exceeded the 2 MiB limit");
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Remote API returned invalid JSON");
    }
  }

  function endpoint(path) {
    return new URL(`${remote.baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
  }

  async function getItems({ type, search, genre, skip = 0, limit = 100 }) {
    if (!remote) {
      const items = DEMO_ITEMS.filter((item) => item.type === type);
      const filtered = items.filter((item) => {
        const matchesSearch = !search || item.name.toLowerCase().includes(search.toLowerCase());
        const matchesGenre = !genre || (item.genres ?? []).some(
          (itemGenre) => itemGenre.toLowerCase() === genre.toLowerCase()
        );
        return matchesSearch && matchesGenre;
      });
      return filtered.slice(skip, skip + limit).map((item) => normalizeItem(item, type));
    }

    const url = endpoint(remote.itemsPath);
    url.searchParams.set("type", type);
    url.searchParams.set("skip", String(skip));
    url.searchParams.set("limit", String(limit));
    if (search) url.searchParams.set("search", search);
    if (genre) url.searchParams.set("genre", genre);
    const payload = await requestJson(url);
    const items = Array.isArray(payload) ? payload : payload.items ?? payload.metas;
    if (!Array.isArray(items)) {
      throw new Error("Remote catalog response must be an array or contain an items array");
    }
    return items.map((item) => normalizeItem(item, type));
  }

  async function getMeta(id, type) {
    const sourceId = withoutAddonId(id);
    if (!remote) {
      const item = DEMO_ITEMS.find((candidate) => candidate.id === sourceId && candidate.type === type);
      return item ? normalizeItem(item, type) : null;
    }

    const url = endpoint(`${remote.itemsPath.replace(/\/+$/, "")}/${encodeURIComponent(sourceId)}`);
    const payload = await requestJson(url);
    const item = payload.meta ?? payload.item ?? payload;
    return normalizeItem(item, type);
  }

  async function getStreams(id, type) {
    const sourceId = withoutAddonId(id);
    if (!remote) {
      const item = DEMO_ITEMS.find((candidate) =>
        candidate.type === type &&
        (candidate.id === sourceId || sourceId.startsWith(`${candidate.id}:`))
      );
      return item ? item.streams.map(normalizeStream) : [];
    }

    const path = remote.streamsPath.replace("{id}", encodeURIComponent(sourceId));
    const payload = await requestJson(endpoint(path));
    const streams = Array.isArray(payload) ? payload : payload.streams;
    if (!Array.isArray(streams)) {
      throw new Error("Remote stream response must be an array or contain a streams array");
    }
    return streams.map(normalizeStream);
  }

  async function loadLiveChannels() {
    if (!liveTv) return [];
    if (playlistCache && playlistCache.expiresAt > Date.now()) return playlistCache.channels;
    if (playlistRequest) return playlistRequest;

    playlistRequest = (async () => {
      const sources = [];
      if (liveTv.playlistFile || liveTv.playlistUrl) {
        sources.push((async () => {
          let text;
          if (liveTv.playlistFile) {
            const stat = await fs.stat(liveTv.playlistFile);
            if (stat.size > MAX_PLAYLIST_BYTES) throw new Error("Live TV playlist exceeded the 5 MiB limit");
            text = await fs.readFile(liveTv.playlistFile, "utf8");
          } else {
            const headers = { Accept: "application/x-mpegURL, application/vnd.apple.mpegurl, text/plain" };
            if (liveTv.token) headers.Authorization = `Bearer ${liveTv.token}`;
            text = await fetchText(liveTv.playlistUrl, headers, "Live TV playlist");
          }
          return parseM3u(text);
        })());
      }
      if (liveTv.tvExplorerUrl) {
        sources.push((async () => {
          const text = await fetchText(liveTv.tvExplorerUrl, { Accept: "application/json" }, "TV Explorer data");
          try {
            return parseTvExplorer(JSON.parse(text));
          } catch (error) {
            throw new Error(`TV Explorer data is invalid: ${error.message}`);
          }
        })());
      }

      const channels = (await Promise.all(sources)).flat();
      playlistCache = {
        channels,
        expiresAt: Date.now() + liveTv.cacheMs
      };
      return channels;
    })();

    try {
      return await playlistRequest;
    } finally {
      playlistRequest = null;
    }
  }

  async function getLiveChannels({ search, genre, skip = 0, limit = 100 } = {}) {
    const channels = await loadLiveChannels();
    const searchTerm = search?.toLowerCase();
    const genreTerm = genre?.toLowerCase();
    return channels
      .filter((channel) => {
        const matchesSearch = !searchTerm ||
          channel.name.toLowerCase().includes(searchTerm) ||
          channel.genres.some((itemGenre) => itemGenre.toLowerCase().includes(searchTerm)) ||
          (channel.description || "").toLowerCase().includes(searchTerm);
        const matchesGenre = !genreTerm ||
          channel.genres.some((itemGenre) => itemGenre.toLowerCase() === genreTerm);
        return matchesSearch && matchesGenre;
      })
      .slice(skip, skip + limit)
      .map(({ streams, ...channel }) => channel);
  }

  async function getLiveMeta(id) {
    const channel = (await loadLiveChannels()).find((item) => item.id === id);
    if (!channel) return null;
    const { streams, ...meta } = channel;
    return {
      ...meta,
      behaviorHints: { isLive: true }
    };
  }

  async function getLiveStream(id) {
    const channel = (await loadLiveChannels()).find((item) => item.id === id);
    return channel
      ? channel.streams.map(normalizeStream)
      : [];
  }

  return {
    getItems,
    getMeta,
    getStreams,
    getLiveChannels,
    getLiveMeta,
    getLiveStream,
    isDemo: !remote,
    hasLiveTv: Boolean(liveTv)
  };
}

module.exports = {
  createProvider,
  normalizeItem,
  normalizeStream,
  parseM3u,
  parseTvExplorer,
  TV_CATEGORIES,
  withAddonId,
  withoutAddonId
};
