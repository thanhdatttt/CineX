import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Put,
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
  Uuid,
} from '../common/request-validation';
import { UserRole } from '../generated/prisma/enums';
import { CinemasService } from './cinemas.service';

class StaffParamsDto extends IdParamsDto {
  @Uuid()
  staffId!: string;
}

@Controller('admin/cinemas/:id/staff')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class CinemaStaffController {
  constructor(private readonly cinemas: CinemasService) {}

  @Get()
  @AcceptRequestInput('query')
  list(@Param() { id }: IdParamsDto, @Query() query: PaginationQueryDto) {
    return this.cinemas.listStaff(id, query);
  }

  @Put(':staffId')
  @HttpCode(204)
  assign(@Param() { id, staffId }: StaffParamsDto) {
    return this.cinemas.assignStaff(id, staffId);
  }

  @Delete(':staffId')
  @HttpCode(204)
  revoke(@Param() { id, staffId }: StaffParamsDto) {
    return this.cinemas.revokeStaff(id, staffId);
  }
}
