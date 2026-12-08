# Remote Media Stremio Addon

A small Node.js addon that provides movie and series catalogs, live TV channels, metadata, search, and stream links to Stremio. It uses only Node's built-in HTTP/fetch APIs; no runtime packages are required.

## Run locally

Requires Node.js 20.6 or newer.

```sh
npm start
```

With no `REMOTE_API_URL`, movies and series use a small demo catalog of open-license Blender Foundation samples. Live TV loads from `LIVE_TV_M3U_URL` or `LIVE_TV_M3U_FILE`. Open `http://localhost:7000/` to see the install link, or add `http://localhost:7000/manifest.json` in Stremio.

Check `http://localhost:7000/health` for provider status.

## Add live TV channels

The addon imports channels from an M3U/M3U8 playlist that you are authorized to use. Set either `LIVE_TV_M3U_URL` for an HTTP(S) playlist or `LIVE_TV_M3U_FILE` for a local file. Do not set both. The optional `LIVE_TV_M3U_TOKEN` is sent as a Bearer token when fetching a remote playlist. The playlist is cached for 300 seconds by default; change this with `LIVE_TV_CACHE_SECONDS`.

Example `.env` values:

```dotenv
LIVE_TV_M3U_URL=https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8
# Set this only if your playlist endpoint requires a Bearer token.
LIVE_TV_M3U_TOKEN=
LIVE_TV_CACHE_SECONDS=300
```

Then start with `node --env-file=.env src/index.js`. The `Live TV` catalog includes every parsed channel, with Stremio search, group-title genre filtering, and pagination. Channel logos and group titles are read from standard `tvg-logo` and `group-title` M3U attributes. This provides live channel metadata and playback links, not an EPG/program schedule. Configure a playlist containing the channels you have rights to access; this project does not provide a third-party channel lineup.

### TV Explorer channels

Set `LIVE_TV_TVEXPLORER_URL=https://tvexplorer.live/project/data/channels.json` to import the channel list that tvexplorer.live loads for its own web app (about 7,000 channels). Each channel carries a category (News, Sports, Kids, ...), country, language, logo, and one stream per available quality. Categories appear as the Live TV genre filter; search also matches country and language names (for example `india` or `hindi`). This source can be combined with an M3U playlist; leave the M3U variables empty to use TV Explorer only. The file is an unofficial data feed of that site and its format may change; channel availability is determined by each broadcaster's stream.

## Connect a remote JSON API

Copy `.env.example` to `.env`, fill in `REMOTE_API_URL` and, if needed, `REMOTE_API_TOKEN`, then start Node with its built-in env-file option:

```sh
node --env-file=.env src/index.js
```

The source API must provide these endpoints (paths can be changed with environment variables):

| Request | Response |
| --- | --- |
| `GET /items?type=movie&search=&genre=&skip=0&limit=100` | An array of items, or `{ "items": [...] }` |
| `GET /items/{id}` | An item, or `{ "item": { ... } }` / `{ "meta": { ... } }` |
| `GET /streams/{id}` | An array of streams, or `{ "streams": [...] }` |

Item fields use Stremio's names where possible: `id`, `type` (`movie` or `series`), `name` (or `title`), `poster`, `background`, `description`, `releaseInfo` (or `year`), `genres`, and optional `videos`. Each series video should have an `id`, `title`, and optionally `season`, `episode`, and `released`. A stream should contain a Stremio-supported `url`, `ytId`, `infoHash`, or `externalUrl`; direct URLs should be playable by the Stremio client.

IDs are prefixed with `rma:` inside Stremio to avoid collisions. The prefix is removed before requests to the source API. For series, the stream endpoint receives the full video ID after `rma:` so the API can resolve a specific episode.

`REMOTE_API_TOKEN` is sent as a Bearer token. Configure this only for an API you trust. The addon server does not expose this value in the manifest.

## Public deployment

Run the process on a machine reachable by Stremio, and put it behind HTTPS using your preferred reverse proxy or hosting platform. Set `PORT` and `PUBLIC_URL` for the deployment. Install the public `https://your-domain/manifest.json` URL in Stremio. Do not expose a private source API token in a public repository.

## Development and tests

```sh
npm run dev
npm test
npm audit
```

## Publish to the Stremio community catalog

1. Deploy this folder to any host that gives you a public HTTPS URL (the included `Dockerfile` works on Render, Railway, Fly.io, or a VPS). The container already defaults to the TV Explorer channel list and listens on `PORT`.
2. Confirm `https://your-domain/manifest.json` opens in a browser.
3. Publish it:

```sh
npm run publish:stremio -- https://your-domain/manifest.json
```

Publishing lists the addon in Stremio's community addons. Only publish a stable URL, since users install that exact address.

## Keeping the channel list healthy

Many community streams go offline over time. `npm run check:streams` downloads the TV Explorer list, tests every stream (and the first variant of each HLS playlist), and writes only working streams to `data/channels.alive.json`. The hosted addon loads that file from GitHub, so refreshing the list is:

```sh
npm run check:streams
git add data/channels.alive.json
git commit -m "Refresh channel list"
git push
```

The check runs from your own network, so geo-restricted streams are judged from your location. The addon picks up the new file within 5 minutes without a redeploy.
