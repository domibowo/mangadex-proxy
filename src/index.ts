export default {
  async fetch(request: Request, env: unknown, ctx: ExecutionContext) {
    const url = new URL(request.url);

    // hanya proxy request GET, endpoint lain (auth, dsb) diblokir demi keamanan
    if (request.method !== "GET") {
      return new Response("Method not allowed", { status: 405 });
    }

    const targetUrl = "https://api.mangadex.org" + url.pathname + url.search;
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

    // clone response supaya bisa di-cache & dikirim balik
    const body = await response.text();
    const newResponse = new Response(body, {
      status: response.status,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        // cache 5 menit di edge Cloudflare — sesuaikan sesuai kebutuhan
        "Cache-Control": "public, max-age=300",
      },
    });

    ctx.waitUntil(cache.put(cacheKey, newResponse.clone()));
    return newResponse;
  },
};
