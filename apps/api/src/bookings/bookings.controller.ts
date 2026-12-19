import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { readIdempotencyKey } from '../common/idempotency';
import {
  AcceptRequestInput,
  IdParamsDto,
  PaginationQueryDto,
} from '../common/request-validation';
import { UserRole } from '../generated/prisma/enums';
import { BookingsService } from './bookings.service';
import { CancelBookingDto } from './cancel-booking.dto';
import { CreateBookingDto } from './create-booking.dto';
import { RateLimit } from '../rate-limit/rate-limit.interceptor';

@Controller('bookings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  @RateLimit('BOOKING')
  @AcceptRequestInput('body')
  create(@Req() request: Request, @Body() input: CreateBookingDto) {
    return this.bookings.create(
      request.user!.id,
      readIdempotencyKey(request),
      input,
    );
  }

  @Post(':id/cancel')
  @RateLimit('CANCELLATION')
  @HttpCode(200)
  @AcceptRequestInput('body')
  cancel(
    @Req() request: Request,
    @Param() { id }: IdParamsDto,
    @Body() { reason }: CancelBookingDto,
  ) {
    return this.bookings.cancel(
      request.user!.id,
      id,
      readIdempotencyKey(request),
      reason,
    );
  }

  @Get()
  @AcceptRequestInput('query')
  list(@Req() request: Request, @Query() query: PaginationQueryDto) {
    return this.bookings.list(request.user!.id, query);
  }

  @Get(':id')
  detail(@Req() request: Request, @Param() { id }: IdParamsDto) {
    return this.bookings.detail(request.user!.id, id);
  }
}
