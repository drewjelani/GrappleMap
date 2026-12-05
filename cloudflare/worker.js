// GrappleMap Worker: static assets for the site, plus the pre-rendered legacy media
// (mkpospages output: res/*.png|mp4|html|svg) from the R2 bucket `grapplemap-media`.
// Only /grapplemap/res/* and /grapplemap/legacy/res/* reach this script (run_worker_first);
// everything else is served straight from static assets.
const MEDIA_PATH = /^\/grapplemap\/(?:legacy\/)?res\/(.+)$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = url.pathname.match(MEDIA_PATH);
    if (!match) return env.ASSETS.fetch(request);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
    }

    const key = `res/${decodeURIComponent(match[1])}`;
    // Range is needed for <video> (Safari refuses mp4 without it); onlyIf handles conditional GETs.
    const object = await env.MEDIA.get(key, { range: request.headers, onlyIf: request.headers });
    if (object === null) return new Response("Not found", { status: 404 });

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("etag", object.httpEtag);
    headers.set("accept-ranges", "bytes");
    headers.set("cache-control", "public, max-age=86400");

    if (!("body" in object)) return new Response(null, { status: 304, headers });

    let status = 200;
    if (object.range && request.headers.has("range")) {
      const { offset = 0, length = object.size - offset } = object.range;
      if ("suffix" in object.range) {
        const start = object.size - object.range.suffix;
        headers.set("content-range", `bytes ${start}-${object.size - 1}/${object.size}`);
      } else {
        headers.set("content-range", `bytes ${offset}-${offset + length - 1}/${object.size}`);
      }
      status = 206;
    }
    return new Response(request.method === "HEAD" ? null : object.body, { status, headers });
  },
};
