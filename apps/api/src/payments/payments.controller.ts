import { Body, Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { readIdempotencyKey } from '../common/idempotency';
import { AcceptRequestInput, IdParamsDto } from '../common/request-validation';
import { UserRole } from '../generated/prisma/enums';
import { StartPaymentDto } from './payment-start.dto';
import { PaymentsService } from './payments.service';
import { RateLimit } from '../rate-limit/rate-limit.interceptor';

@Controller('bookings/:id/payment')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @RateLimit('PAYMENT')
  @AcceptRequestInput('body')
  start(
    @Req() request: Request,
    @Param() { id }: IdParamsDto,
    @Body() input: StartPaymentDto,
  ) {
    return this.payments.start(
      request.user!.id,
      id,
      readIdempotencyKey(request),
      input,
    );
  }
}
