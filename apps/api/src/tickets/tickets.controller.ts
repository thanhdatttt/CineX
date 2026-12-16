import { Controller, Get, Header, Param, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { IdParamsDto } from '../common/request-validation';
import { UserRole } from '../generated/prisma/enums';
import { TicketsService } from './tickets.service';

@Controller('tickets')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(@Req() request: Request, @Param() { id }: IdParamsDto) {
    return this.tickets.detail(request.user!.id, id);
  }
}
