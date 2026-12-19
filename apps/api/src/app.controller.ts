import { Controller, Get, Header, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AppService } from './app.service';
import { ReadinessService } from './health/readiness.service';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly readiness: ReadinessService,
  ) {}

  @Get()
  @Header('Content-Type', 'text/plain; charset=utf-8')
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  getHealth(): { status: string } {
    return { status: 'ok' };
  }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async getReadiness(@Res({ passthrough: true }) response: Response) {
    const result = await this.readiness.check();
    if (result.status === 'unavailable') response.status(503);
    return result;
  }
}
