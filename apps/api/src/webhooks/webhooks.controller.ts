import { Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AcceptRequestInput } from '../common/request-validation';
import { WebhooksService } from './webhooks.service';
import { RateLimit } from '../rate-limit/rate-limit.interceptor';

@Controller('webhooks/mock-payment')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Post()
  @RateLimit('WEBHOOK')
  @HttpCode(200)
  @AcceptRequestInput('rawBody')
  receive(@Req() request: Request) {
    const signatures = request.headersDistinct['x-mock-payment-signature'];
    // RequestInputInterceptor has validated the body as a nonempty Buffer.
    return this.webhooks.receive(
      request.body as Buffer,
      signatures?.length === 1 ? signatures[0] : undefined,
    );
  }
}
