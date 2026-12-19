import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { catchError, from, mergeMap, throwError } from 'rxjs';
import type { RateLimitPolicy } from './rate-limit.config';
import { RateLimitService } from './rate-limit.service';

export const RateLimit = Reflector.createDecorator<RateLimitPolicy>();

@Injectable()
export class RateLimitInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimitService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler<unknown>) {
    const policy = this.reflector.get(RateLimit, context.getHandler());
    if (!policy) return next.handle();

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const wait = await this.limiter.consume(policy, request);
    if (wait === 'unavailable') {
      if (policy === 'CATALOGUE') return next.handle();
      http.getResponse<Response>().setHeader('Retry-After', '2');
      throw new ServiceUnavailableException();
    }
    if (wait > 0) {
      http.getResponse<Response>().setHeader('Retry-After', String(wait));
      throw new HttpException('Too many requests.', 429);
    }

    const result = next.handle();
    if (policy !== 'LOGIN') return result;
    return result.pipe(
      catchError((error: unknown) => {
        if (!(error instanceof UnauthorizedException))
          return throwError(() => error);
        return from(this.limiter.recordLoginResult(request, false)).pipe(
          mergeMap(() => throwError(() => error)),
        );
      }),
      mergeMap(async (response) => {
        await this.limiter.recordLoginResult(request, true);
        return response;
      }),
    );
  }
}
