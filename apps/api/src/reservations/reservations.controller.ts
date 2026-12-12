import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AcceptRequestInput } from '../common/request-validation';
import { UserRole } from '../generated/prisma/enums';
import { CreateReservationDto } from './create-reservation.dto';
import { ReservationsService } from './reservations.service';

@Controller('reservations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  @Post()
  @AcceptRequestInput('body')
  create(@Req() request: Request, @Body() input: CreateReservationDto) {
    const values = request.headersDistinct['idempotency-key'];
    const key = values?.[0];
    if (
      values?.length !== 1 ||
      !key ||
      !/^[\x21-\x7e]{1,255}$/.test(key) ||
      key.includes(',')
    ) {
      throw new BadRequestException();
    }
    return this.reservations.create(request.user!.id, key, input);
  }
}
