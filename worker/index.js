// Cloudflare Worker in front of the static build.
//  • /v1/*  → proxied to the Bimayantra API (API_ORIGIN), so the browser still sees ONE origin:
//             session cookies (HttpOnly, SameSite) keep working without CORS — same as the Vite dev proxy.
//  • anything else → static assets from ./dist (SPA fallback to index.html is handled by [assets]).
export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (url.pathname === '/v1' || url.pathname.startsWith('/v1/')) {
      if (!env.API_ORIGIN) {
        return Response.json(
          { error: { code: 'API_NOT_CONFIGURED', messageId: 'GEN-07', message: 'API_ORIGIN is not set on the Cloudflare Worker.' } },
          { status: 503 },
        )
      }
      const target = new URL(url.pathname + url.search, env.API_ORIGIN)
      const headers = new Headers(request.headers)
      headers.set('X-Forwarded-Host', url.host)
      headers.set('X-Forwarded-Proto', url.protocol.replace(':', ''))
      const ip = request.headers.get('CF-Connecting-IP')
      if (ip) headers.set('X-Forwarded-For', ip)

      // The body is read in full and sent with its length, not streamed: a streamed upload (sent in chunks with no
      // Content-Length) failed between Cloudflare and the API's nginx with 525 for files over a few hundred KB,
      // while small JSON bodies passed. Uploads are at most 20 MB, well within a Worker's memory.
      const hasBody = !['GET', 'HEAD'].includes(request.method)
      const body = hasBody ? await request.arrayBuffer() : undefined
      headers.delete('transfer-encoding')
      if (hasBody) headers.set('content-length', String(body.byteLength))

      // Cloudflare could not reach the API on this attempt (522 connection timed out, 525 TLS handshake failed, or the
      // connection failed outright): the request never got to the server, so sending it again is safe for every
      // method. 520 (connection dropped without a reply) may have reached the server: retried only for GET / HEAD.
      // Up to 3 attempts, 300 ms then 900 ms apart; the body was read in full above, so it can be sent again.
      const idempotent = !hasBody
      const send = () => fetch(target, { method: request.method, headers, body, redirect: 'manual' })
      let last
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, attempt === 1 ? 300 : 900))
        try {
          last = await send()
          if (last.status === 522 || last.status === 525 || (idempotent && last.status === 520)) continue
          return last
        } catch (e) {
          last = e
        }
      }
      if (last instanceof Response) return last
      return Response.json(
        { error: { code: 'API_UNREACHABLE', messageId: 'GEN-07', message: 'The API could not be reached. Try again in a moment.' } },
        { status: 502 },
      )
    }

    return env.ASSETS.fetch(request)
  },
}