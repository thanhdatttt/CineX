import {
  Body,
  Controller,
  Get,
  Param,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { readIdempotencyKey } from '../common/idempotency';
import { AcceptRequestInput, IdParamsDto } from '../common/request-validation';
import { UserRole } from '../generated/prisma/enums';
import { CreateReservationDto } from './create-reservation.dto';
import { ReservationsService } from './reservations.service';
import { RateLimit } from '../rate-limit/rate-limit.interceptor';

@Controller('reservations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Get(':id')
  detail(@Req() request: Request, @Param() { id }: IdParamsDto) {
    return this.reservations.detail(request.user!.id, id);
  }

  @Post(':id/release')
  @RateLimit('RELEASE')
  @HttpCode(200)
  release(@Req() request: Request, @Param() { id }: IdParamsDto) {
    return this.reservations.release(request.user!.id, id);
  }

  @Post()
  @RateLimit('RESERVATION')
  @AcceptRequestInput('body')
  create(@Req() request: Request, @Body() input: CreateReservationDto) {
    return this.reservations.create(
      request.user!.id,
      readIdempotencyKey(request),
      input,
    );
  }
}
