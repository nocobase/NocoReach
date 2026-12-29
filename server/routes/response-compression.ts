import { readFile } from 'node:fs/promises';
import type { Application } from '@nocobase/app-server/application';
import { defineHttpMiddleware } from '@nocobase/app-server/router';

// Only compress built assets and fixed-shape reads. Never transform authentication,
// upload, event-stream, proxy or error responses.
const report =
  /^\/api\/nocoreach\/(?:nrTaskWork\/(?:list|board|results)|nrStrategy\/state|nrSiteContent\/list|nrDataViews\/(?:search|website|websiteTables|aiTraffic))$/;

export function acceptsGzip(value: string): boolean {
  let wildcard = false;
  for (const item of value.toLowerCase().split(',')) {
    const [name, weight] = item.trim().split(/\s*;\s*/);
    const accepts =
      weight === undefined ||
      (/^q=(?:1(?:\.0{0,3})?|0\.\d{1,3})$/.test(weight) &&
        Number(weight.slice(2)) > 0);
    if (name === 'gzip') return accepts;
    if (name === '*') wildcard = accepts;
  }
  return wildcard;
}

export const responseCompression = defineHttpMiddleware<Application>({
  name: 'nocoreach/response-compression',
  register(router, app) {
    router.use('*', async (ctx, next) => {
      await next();
      const { path, method } = ctx.req;
      const asset =
        method === 'GET' &&
        /^\/assets\/(?:[\w-]+\/)*[\w.-]+\.(?:js|css)$/.test(path);
      if (!asset && !(method === 'POST' && report.test(path))) return;
      const response = ctx.res;
      const { body } = response;
      const headers = response.headers;
      if (
        !body ||
        response.status !== 200 ||
        response.bodyUsed ||
        headers.has('content-encoding') ||
        headers.has('content-range') ||
        headers.get('cache-control')?.includes('no-transform') ||
        (asset && !headers.get('cache-control')?.includes('immutable')) ||
        (!asset &&
          !headers.get('content-type')?.startsWith('application/json')) ||
        (headers.has('content-length') &&
          Number(headers.get('content-length')) < 2048)
      )
        return;
      headers.append('Vary', 'Accept-Encoding');
      if (!acceptsGzip(ctx.req.header('Accept-Encoding') ?? '')) return;
      // The SPA has already checked the mount, file and immutable cache policy.
      // A deployment without the sidecars can still serve the original assets.
      if (asset) {
        const bytes = await readFile(
          app.paths.client(path.slice(1) + '.gz'),
        ).catch(() => undefined);
        if (!bytes) return;
        await body.cancel();
        ctx.res = new Response(bytes, response);
        ctx.res.headers.set('Content-Length', String(bytes.length));
        ctx.res.headers.set('Content-Encoding', 'gzip');
        ctx.res.headers.delete('ETag');
        return;
      }
      // The Node adapter materializes the response lazily. Strip the original length after Hono merges headers.
      ctx.res = new Response(
        body.pipeThrough(new CompressionStream('gzip')),
        response,
      );
      ctx.res.headers.delete('Content-Length');
      ctx.res.headers.delete('ETag');
      ctx.res.headers.set('Content-Encoding', 'gzip');
    });
  },
});
