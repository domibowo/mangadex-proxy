# mangadex-proxy

[![CI](https://github.com/domibowo/mangadex-proxy/actions/workflows/ci.yml/badge.svg)](https://github.com/domibowo/mangadex-proxy/actions/workflows/ci.yml)

A small Cloudflare Worker that sits between
[Mangaholic](https://github.com/domibowo/MangaHolic), a React Native manga
reader, and [MangaDex](https://mangadex.org).

## Why it exists

MangaDex is blocked by DNS in Indonesia, so a direct request from a phone
fails. That applies to the API and also to the cover image CDN. The app sends
both through this Worker instead.

## What it does

| Request | Forwarded to | Kept for |
|---|---|---|
| `GET /covers/...` | `https://uploads.mangadex.org` | 7 days |
| Any other `GET` | `https://api.mangadex.org` | 5 minutes |

- The path and query string are forwarded unchanged.
- Any method other than `GET` gets `405`, so nothing can be written to MangaDex
  through the proxy.
- Only `200` responses are cached. Errors are sent with `Cache-Control:
  no-store`, so a rate limit or an outage is not replayed to later requests.
- Cover bytes are streamed through as they are.
- Responses carry `Access-Control-Allow-Origin: *`.

## Limitations

- There is no authentication or rate limiting. Anyone who knows the URL can use
  it for `GET` requests.
- The cache is local to each Cloudflare data center.
- `/at-home/server` is cached like the rest of the API, so asking again within
  5 minutes can return the same image server.
- Chapter pages do not go through the proxy. The app loads them straight from
  the image server that MangaDex returns.

## Development

Tested with Node 24.

```bash
npm ci
```

```bash
npm run dev
```

This serves the Worker on `http://localhost:8787`. If MangaDex is blocked on
your network, it is blocked for the local Worker too.

## Checks

```bash
npm test -- --run
```

```bash
npx tsc --noEmit
```

```bash
npx tsc --noEmit -p test
```

Tests run inside the Workers runtime with MangaDex faked. GitHub Actions runs
all three checks on every pull request and push to `main`.

## Deploy

```bash
npm run deploy
```

Wrangler asks you to sign in to your Cloudflare account the first time.

## License

[MIT](./LICENSE). Manga data and artwork served through the proxy belong to
their owners. This is a non-commercial portfolio project, not affiliated with
MangaDex.
