export default {
  async fetch(request: Request, env: unknown, ctx: ExecutionContext) {
    const url = new URL(request.url);

    // hanya proxy request GET, endpoint lain (auth, dsb) diblokir demi keamanan
    if (request.method !== "GET") {
      return new Response("Method not allowed", { status: 405 });
    }

    // Cover image di-hosting di domain terpisah (uploads.mangadex.org),
    // bukan api.mangadex.org — dan domain ini ikut di-DNS-block ISP
    // Indonesia sama seperti domain API. Path /covers/* di-route ke sana.
    const isCoverAsset = url.pathname.startsWith("/covers/");
    const upstreamOrigin = isCoverAsset
      ? "https://uploads.mangadex.org"
      : "https://api.mangadex.org";
    const targetUrl = upstreamOrigin + url.pathname + url.search;

    const cacheKey = new Request(targetUrl, request);
    const cache = caches.default;

    // cek cache dulu
    let response = await cache.match(cacheKey);
    if (response) {
      return response;
    }

    // fetch ke MangaDex asli
    response = await fetch(targetUrl, {
      headers: { "User-Agent": "mangadex-proxy/1.0" },
    });

    let newResponse: Response;
    if (isCoverAsset) {
      // Passthrough biner langsung (jangan dibaca lewat .text(), akan
      // merusak isi image) — filename cover MangaDex content-addressed
      // (UUID unik per upload), jadi aman di-cache lama.
      newResponse = new Response(response.body, {
        status: response.status,
        headers: {
          "Content-Type": response.headers.get("Content-Type") ?? "image/jpeg",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "public, max-age=604800, immutable",
        },
      });
    } else {
      // clone response supaya bisa di-cache & dikirim balik
      const body = await response.text();
      newResponse = new Response(body, {
        status: response.status,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          // cache 5 menit di edge Cloudflare — sesuaikan sesuai kebutuhan
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    ctx.waitUntil(cache.put(cacheKey, newResponse.clone()));
    return newResponse;
  },
};
