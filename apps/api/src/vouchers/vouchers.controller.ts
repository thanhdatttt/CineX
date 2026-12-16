import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  AcceptRequestInput,
  IdParamsDto,
  PaginationQueryDto,
} from '../common/request-validation';
import { UserRole } from '../generated/prisma/enums';
import { CreateVoucherDto, UpdateVoucherDto } from './voucher.dto';
import { VouchersService } from './vouchers.service';

@Controller('admin/vouchers')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class VouchersController {
  constructor(private readonly vouchers: VouchersService) {}

  @Post()
  @AcceptRequestInput('body')
  create(@Body() input: CreateVoucherDto) {
    return this.vouchers.create(input);
  }

  @Get()
  @AcceptRequestInput('query')
  list(@Query() query: PaginationQueryDto) {
    return this.vouchers.list(query);
  }

  @Get(':id')
  detail(@Param() { id }: IdParamsDto) {
    return this.vouchers.detail(id);
  }

  @Patch(':id')
  @AcceptRequestInput('body')
  update(@Param() { id }: IdParamsDto, @Body() input: UpdateVoucherDto) {
    return this.vouchers.update(id, input);
  }
}
