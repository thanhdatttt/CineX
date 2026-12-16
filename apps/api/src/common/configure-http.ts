import { BadRequestException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parse } from 'node:querystring';

const nonemptyJsonRequests = new WeakSet<IncomingMessage>();

export function hasJsonBody(request: IncomingMessage): boolean {
  return nonemptyJsonRequests.has(request);
}

export function configureHttp(app: NestExpressApplication) {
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
