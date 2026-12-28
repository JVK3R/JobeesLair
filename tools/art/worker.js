// art.jobees.org (1.0): the catalog's copies of pictures only Sony serves, kept in Workers KV (the ART namespace; R2 is
// not turned on for the account, and KV comes with the Workers Paid plan). A jailbroken console's
// network blocks Sony, and a console must never ask Sony for a picture anyway; tools/catalog/meta.mjs (JVK3R/
// JobeesLair-Lists' workflow, on GitHub's machines) fetches the store's own resized copy and puts it here, and the app
// loads it from here (app/state/catalog-meta.js).
//
//   GET|HEAD /ps5/<title id>/cover            anyone: the picture, cached a week
//   PUT      /ps5/<title id>/cover            the builder only (Authorization: Bearer <ART_KEY>): a PNG or JPEG, 3 MiB at most
//   (and the same for /hero, the backdrop, and 1.0.1: /shot0 to /shot3, a game page's screenshots)
//
// Nothing else is answered. ART_KEY is a Worker secret (wrangler secret put ART_KEY) and the Lists repository's
// Actions secret of the same name.
const PATH = /^\/ps5\/((?:CUSA|PPSA)\d{5})\/(cover|hero|shot[0-3])$/;
const MAX_BYTES = 3 * 1024 * 1024;
const WEEK = 7 * 24 * 3600;

function same(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
const kind = (bytes) => bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 ? "image/png"
  : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "image/jpeg" : null;
const plain = (status, text) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = PATH.exec(url.pathname);
    if (!match) return plain(404, "Not found");
    const key = `ps5/${match[1]}/${match[2]}`;
    if (request.method === "GET" || request.method === "HEAD") {
      const { value, metadata } = await env.ART.getWithMetadata(key, { type: "arrayBuffer", cacheTtl: 3600 });
      if (!value) return new Response(null, { status: 404, headers: { "cache-control": "public, max-age=3600" } });
      const headers = { "content-type": metadata?.type || "application/octet-stream", "cache-control": `public, max-age=${WEEK}`, "content-length": String(value.byteLength) };
      if (metadata?.at) headers.etag = `"${metadata.at}"`;
      return new Response(request.method === "HEAD" ? null : value, { headers });
    }
    if (request.method === "PUT") {
      const given = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (!env.ART_KEY || !same(given, env.ART_KEY)) return plain(401, "No");
      const length = Number(request.headers.get("content-length") || 0);
      if (length > MAX_BYTES) return plain(413, "Too large");
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_BYTES) return plain(413, "Too large");
      const type = kind(bytes);
      if (!type) return plain(415, "A PNG or JPEG only");
      const source = (request.headers.get("x-source") || "").slice(0, 400);
      await env.ART.put(key, bytes, { metadata: { type, source, at: new Date().toISOString() } });
      return plain(201, "Kept");
    }
    return plain(405, "Not allowed");
  },
};
