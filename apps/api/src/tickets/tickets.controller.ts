import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AcceptRequestInput, IdParamsDto } from '../common/request-validation';
import { ValidateTicketDto } from './ticket-admission';
import { UserRole } from '../generated/prisma/enums';
import { TicketsService } from './tickets.service';
import { RateLimit } from '../rate-limit/rate-limit.interceptor';

@Controller('tickets')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get(':id')
  @Roles(UserRole.CUSTOMER)
  @Header('Cache-Control', 'private, no-store')
  detail(@Req() request: Request, @Param() { id }: IdParamsDto) {
    return this.tickets.detail(request.user!.id, id);
  }

  @Post('validate')
  @RateLimit('TICKET')
  @Roles(UserRole.STAFF)
  @AcceptRequestInput('body')
  @HttpCode(200)
  validate(@Req() request: Request, @Body() input: ValidateTicketDto) {
    return this.tickets.validate(request.user!.id, input);
  }
}
