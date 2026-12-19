import { BadRequestException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { parse } from 'node:querystring';
import { requestLog } from './request-log';

const nonemptyJsonRequests = new WeakSet<IncomingMessage>();

export function hasJsonBody(request: IncomingMessage): boolean {
  return nonemptyJsonRequests.has(request);
}

export function configureHttp(
  app: NestExpressApplication,
  proxies = loadTrustedProxies(process.env.TRUSTED_PROXY_CIDRS),
) {
  app.use(requestLog);
  app.set('trust proxy', proxies);
  app.set('query parser', (query: string) => {
    try {
      decodeURIComponent(query);
    } catch {
      throw new BadRequestException();
    }
    // Preserve repeated keys so validation can reject arrays for scalar fields.
    return parse(query, '&', '=', { maxKeys: 0 });
  });
  // Keep the provider payload as bytes until its signature has been verified.
  app.useBodyParser('raw', {
    limit: '100kb',
    inflate: false,
    type: (request: IncomingMessage) =>
      request.method === 'POST' &&
      /^\/webhooks\/mock-payment\/?$/i.test(request.url?.split('?')[0] ?? '') &&
      /^application\/json(?:\s*;|$)/i.test(
        request.headers['content-type'] ?? '',
      ),
  });
  app.useBodyParser('json', {
    limit: '100kb',
    verify: (
      request: IncomingMessage,
      _response: ServerResponse,
      body: Buffer,
    ) => {
      if (body.length > 0) nonemptyJsonRequests.add(request);
    },
  });
}

export function loadTrustedProxies(
  value: string | undefined,
): string[] | false {
  if (!value?.trim()) return false;
  const proxies = value.split(',').map((entry) => entry.trim());
  for (const proxy of proxies) {
    const [address, bits, extra] = proxy.split('/');
    const family = isIP(address);
    if (
      !family ||
      extra !== undefined ||
      (bits !== undefined &&
        (!/^[1-9]\d{0,2}$/.test(bits) ||
          Number(bits) > (family === 4 ? 32 : 128)))
    ) {
      throw new Error(
        'TRUSTED_PROXY_CIDRS must contain explicit IPs or CIDRs.',
      );
    }
  }
  return proxies;
}
