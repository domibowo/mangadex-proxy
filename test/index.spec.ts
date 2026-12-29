import { createExecutionContext, reset, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

async function call(path: string, init?: RequestInit<IncomingRequestCfProperties>) {
	const ctx = createExecutionContext();
	const response = await worker.fetch(new IncomingRequest(`https://proxy.test${path}`, init), env, ctx);
	// Tunggu cache.put selesai supaya request berikutnya bisa melihat hasilnya.
	await waitOnExecutionContext(ctx);
	return response;
}

/** Ganti MangaDex dengan jawaban berurutan; yang terakhir dipakai terus. */
function upstream(...replies: Array<() => Response>) {
	let call = 0;
	return vi
		.spyOn(globalThis, "fetch")
		.mockImplementation(async () => replies[Math.min(call++, replies.length - 1)]());
}

const json = (status: number, body: unknown) => () => Response.json(body, { status });
const image = () => () =>
	new Response(new Uint8Array([0xff, 0xd8, 0xff, 0x00]), {
		headers: { "Content-Type": "image/jpeg" },
	});

afterEach(async () => {
	vi.restoreAllMocks();
	await reset();
});

describe("forwarding", () => {
	it("forwards API requests to api.mangadex.org with path and query", async () => {
		const fetchSpy = upstream(json(200, { result: "ok" }));

		const response = await call("/manga?title=a&limit=2");

		expect(await response.json()).toEqual({ result: "ok" });
		expect(fetchSpy.mock.calls[0][0]).toBe("https://api.mangadex.org/manga?title=a&limit=2");
	});

	it("forwards covers to uploads.mangadex.org without altering the bytes", async () => {
		const fetchSpy = upstream(image());

		const response = await call("/covers/m1/cover.jpg");

		expect(new Uint8Array(await response.arrayBuffer())).toEqual(
			new Uint8Array([0xff, 0xd8, 0xff, 0x00]),
		);
		expect(fetchSpy.mock.calls[0][0]).toBe("https://uploads.mangadex.org/covers/m1/cover.jpg");
	});

	it("rejects anything but GET without calling MangaDex", async () => {
		const fetchSpy = upstream(json(200, {}));

		const response = await call("/manga", { method: "POST" });

		expect(response.status).toBe(405);
		expect(fetchSpy).not.toHaveBeenCalled();
	});
});

describe("caching", () => {
	it.each([
		["/manga/ok", json(200, { result: "ok" }), "public, max-age=300"],
		["/covers/m1/ok.jpg", image(), "public, max-age=604800, immutable"],
	])("serves a successful %s from cache", async (path, reply, cacheControl) => {
		const fetchSpy = upstream(reply);

		await call(path);
		const second = await call(path);

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(second.status).toBe(200);
		expect(second.headers.get("Cache-Control")).toBe(cacheControl);
	});

	it.each([
		["/manga/not-found", 404],
		["/manga/rate-limited", 429],
		["/manga/broken", 500],
		["/covers/m1/not-found.jpg", 404],
	])("does not keep an error for %s (%i)", async (path, status) => {
		const fetchSpy = upstream(json(status, {}), json(200, { result: "ok" }));

		const first = await call(path);
		const second = await call(path);

		expect(first.status).toBe(status);
		expect(first.headers.get("Cache-Control")).toBe("no-store");
		expect(second.status).toBe(200);
		expect(fetchSpy).toHaveBeenCalledTimes(2);
	});

	it("ignores an error that an earlier version left in the cache", async () => {
		await caches.default.put(
			"https://uploads.mangadex.org/covers/m1/stale.jpg",
			new Response("gone", { status: 404, headers: { "Cache-Control": "public, max-age=604800" } }),
		);
		upstream(image());

		const response = await call("/covers/m1/stale.jpg");

		expect(response.status).toBe(200);
	});
});
