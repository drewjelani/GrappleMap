// GrappleMap Worker: static assets for the site, plus the pre-rendered legacy media
// (mkpospages output: res/*.png|mp4|html|svg) from the R2 bucket `grapplemap-media`, for the
// legacy pages; old top-level position-page links are redirected to the app instead.
// Only /grapplemap/res/* and /grapplemap/legacy/res/* reach this script (run_worker_first);
// everything else is served straight from static assets.
const MEDIA_PATH = /^\/grapplemap\/(?:legacy\/)?res\/(.+)$/;
// Old position-page links outside legacy/ (res/p123e.html) go to the app's live position page.
const POSITION_PAGE = /^\/grapplemap\/res\/p(\d+)([nesw])\.html$/i;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const page = url.pathname.match(POSITION_PAGE);
    if (page) {
      const view = page[2] === "e" ? "" : `?v=${page[2]}`;
      return Response.redirect(new URL(`/grapplemap/position/${page[1]}${view}`, url).toString(), 301);
    }
    const match = url.pathname.match(MEDIA_PATH);
    if (!match) return env.ASSETS.fetch(request);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
    }

    // The legacy search page builds `${image_url}/p…` with image_url='res/', i.e. `res//p…`
    // (Caddy normalises that; do the same), so collapse slashes in the object key.
    const key = `res/${decodeURIComponent(match[1]).replace(/^\/+/, "").replace(/\/{2,}/g, "/")}`;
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
    const range = object.range;
    if (range && request.headers.has("range")) {
      // R2Range is {offset, length} | {suffix}; absent members may be present as undefined.
      let start;
      let end;
      if (typeof range.suffix === "number") {
        start = Math.max(0, object.size - range.suffix);
        end = object.size - 1;
      } else {
        start = typeof range.offset === "number" ? range.offset : 0;
        end = typeof range.length === "number" ? start + range.length - 1 : object.size - 1;
      }
      headers.set("content-range", `bytes ${start}-${end}/${object.size}`);
      headers.set("content-length", String(end - start + 1));
      status = 206;
    }
    return new Response(request.method === "HEAD" ? null : object.body, { status, headers });
  },
};
