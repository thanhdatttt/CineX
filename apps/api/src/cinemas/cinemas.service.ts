import { Injectable, NotFoundException } from '@nestjs/common';
import { PaginationQueryDto } from '../common/request-validation';
import { RecordStatus } from '../generated/prisma/enums';
import { PrismaService } from '../database/prisma.service';
import {
  CreateCinemaDto,
  ListAdminCinemasQueryDto,
  UpdateCinemaDto,
} from './cinema.dto';

const cinemaFields = {
  id: true,
  name: true,
  address: true,
  timezone: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class CinemasService {
  constructor(private readonly prisma: PrismaService) {}

  async listPublic(query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = { status: RecordStatus.ACTIVE };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.cinema.findMany({
        where,
        select: cinemaFields,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.cinema.count({ where }),
    ]);
    return {
      data: items,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getPublic(id: string) {
    const cinema = await this.prisma.cinema.findFirst({
      where: { id, status: RecordStatus.ACTIVE },
      select: cinemaFields,
    });
    if (!cinema) throw new NotFoundException('Cinema not found.');
    return { data: cinema };
  }

  async listAdmin({ page, limit, status }: ListAdminCinemasQueryDto) {
    const where = status === undefined ? {} : { status };
    const [data, total] = await this.prisma.$transaction(
      [
        this.prisma.cinema.findMany({
          where,
          select: cinemaFields,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        this.prisma.cinema.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getAdmin(id: string) {
    const cinema = await this.prisma.cinema.findUnique({
      where: { id },
      select: cinemaFields,
    });
    if (!cinema) throw new NotFoundException('Cinema not found.');
    return { data: cinema };
  }

  async create(input: CreateCinemaDto) {
    return {
      data: await this.prisma.cinema.create({
        data: input,
        select: cinemaFields,
      }),
    };
  }

  async update(id: string, input: UpdateCinemaDto) {
    await this.requireCinema(id);
    return {
      data: await this.prisma.cinema.update({
        where: { id },
        data: input,
        select: cinemaFields,
      }),
    };
  }

  async setStatus(id: string, status: RecordStatus) {
    await this.requireCinema(id);
    return {
      data: await this.prisma.cinema.update({
        where: { id },
        data: { status },
        select: cinemaFields,
      }),
    };
  }

  async listStaff(cinemaId: string, { page, limit }: PaginationQueryDto) {
    await this.requireCinema(cinemaId);
    const where = { cinemaId };
    const [data, total] = await this.prisma.$transaction(
      [
        this.prisma.staffCinema.findMany({
          where,
          select: { staffId: true },
          orderBy: { staffId: 'asc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        this.prisma.staffCinema.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async assignStaff(cinemaId: string, staffId: string) {
    await this.requireCinema(cinemaId);
    await this.prisma.$transaction(async (tx) => {
      const [staff] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM users WHERE id = ${staffId}::uuid
          AND role = 'STAFF' AND status = 'ACTIVE' FOR SHARE
      `;
      if (!staff) throw new NotFoundException();
      await tx.staffCinema.createMany({
        data: [{ cinemaId, staffId }],
        skipDuplicates: true,
      });
    });
  }

  async revokeStaff(cinemaId: string, staffId: string) {
    await this.requireCinema(cinemaId);
    await this.prisma.staffCinema.deleteMany({ where: { cinemaId, staffId } });
  }

  private async requireCinema(id: string): Promise<void> {
    const cinema = await this.prisma.cinema.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!cinema) throw new NotFoundException('Cinema not found.');
  }
}
