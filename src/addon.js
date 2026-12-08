const { createProvider, withAddonId, TV_CATEGORIES } = require("./provider");

const manifest = {
  id: "com.rammy.livetv",
  version: "0.1.0",
  name: "RammyLiveTv",
  description: "Free live TV channels from around the world, searchable by name, country, language and category.",
  resources: [
    "catalog",
    { name: "meta", types: ["movie", "series", "tv"], idPrefixes: ["rma:"] },
    { name: "stream", types: ["movie", "series", "tv"], idPrefixes: ["rma:"] }
  ],
  types: ["movie", "series", "tv"],
  catalogs: [
    {
      type: "movie",
      id: "remote-movies",
      name: "Remote Movies",
      extra: [
        { name: "search", isRequired: false },
        { name: "genre", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "series",
      id: "remote-series",
      name: "Remote Series",
      extra: [
        { name: "search", isRequired: false },
        { name: "genre", isRequired: false },
        { name: "skip", isRequired: false }
      ]
    },
    {
      type: "tv",
      id: "live-channels",
      name: "RammyLiveTv",
      extra: [
        { name: "search", isRequired: false },
        { name: "genre", options: TV_CATEGORIES, isRequired: false },
        { name: "skip", isRequired: false }
      ]
    }
  ],
  behaviorHints: {
    configurable: false,
    p2p: false
  }
};

function parseSkip(value) {
  const skip = Number.parseInt(value ?? "0", 10);
  return Number.isFinite(skip) && skip > 0 ? Math.min(skip, 100000) : 0;
}

function createAddon(provider = createProvider()) {
  async function handle({ resource, type, id, extra = {} }) {
    if (resource === "manifest") return manifest;
    if (type === "tv") {
      if (resource === "catalog") {
        if (id !== "live-channels") return { metas: [] };
        const channels = await provider.getLiveChannels({
          search: extra.search?.trim(),
          genre: extra.genre,
          skip: parseSkip(extra.skip),
          limit: 100
        });
        return {
          metas: channels.map((channel) => ({
            id: channel.id,
            type: "tv",
            name: channel.name,
            poster: channel.poster ||
              "https://dummyimage.com/300x300/18332f/f2e9d8.png&text=Live+TV",
            posterShape: channel.posterShape || "square",
            ...(channel.genres.length ? { genres: channel.genres } : {}),
            ...(channel.description ? { description: channel.description } : {})
          }))
        };
      }
      if (resource === "meta") return { meta: await provider.getLiveMeta(id) };
      if (resource === "stream") return { streams: await provider.getLiveStream(id) };
      return {};
    }

    if (!["movie", "series"].includes(type)) {
      if (resource === "catalog") return { metas: [] };
      if (resource === "stream") return { streams: [] };
      return { meta: null };
    }

    if (resource === "catalog") {
      const expectedCatalog = type === "movie" ? "remote-movies" : "remote-series";
      if (id !== expectedCatalog) return { metas: [] };
      const items = await provider.getItems({
        type,
        search: extra.search?.trim(),
        genre: extra.genre,
        skip: parseSkip(extra.skip),
        limit: 100
      });
      return {
        metas: items.map((item) => ({
          id: withAddonId(item.id),
          type,
          name: item.name,
          poster: item.poster,
          posterShape: item.posterShape,
          ...(item.background ? { background: item.background } : {}),
          ...(item.description ? { description: item.description } : {}),
          ...(item.releaseInfo ? { releaseInfo: item.releaseInfo } : {}),
          ...(item.genres ? { genres: item.genres } : {}),
          ...(item.imdbRating ? { imdbRating: item.imdbRating } : {})
        }))
      };
    }

    if (resource === "meta") {
      const meta = await provider.getMeta(id, type);
      return { meta };
    }

    if (resource === "stream") {
      return { streams: await provider.getStreams(id, type) };
    }

    return {};
  }

  const activeManifest = provider.isDemo
    ? {
      ...manifest,
      types: ["tv"],
      resources: manifest.resources.map((resource) =>
        typeof resource === "string" ? resource : { ...resource, types: ["tv"] }),
      catalogs: manifest.catalogs.filter((catalog) => catalog.type === "tv")
    }
    : manifest;

  return { manifest: activeManifest, handle, provider };
}

module.exports = { createAddon, manifest, parseSkip };
