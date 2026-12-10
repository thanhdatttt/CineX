import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PaginationQueryDto } from '../common/request-validation';
import { ApiError } from '../common/api-error';
import { showtimeTurnoverMinutes } from '../config';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import {
  InventoryStatus,
  PublicationStatus,
  RecordStatus,
  ShowtimeStatus,
} from '../generated/prisma/enums';
import type {
  CreateShowtimeDto,
  PublicShowtimesQueryDto,
  UpdateShowtimeDto,
} from './showtime.dto';

const publicShowtimeFields = {
  id: true,
  startsAt: true,
  endsAt: true,
  status: true,
  movie: { select: { id: true, title: true } },
  room: {
    select: {
      id: true,
      name: true,
      cinema: { select: { id: true, name: true, timezone: true } },
    },
  },
} satisfies Prisma.ShowtimeSelect;

@Injectable()
export class ShowtimesService {
  constructor(private readonly prisma: PrismaService) {}

  async listPublic(
    cinemaId: string,
    { date, page, limit }: PublicShowtimesQueryDto,
  ) {
    const now = new Date();
    return this.prisma.$transaction(
      async (tx) => {
        const cinema = await tx.cinema.findUnique({
          where: { id: cinemaId, status: RecordStatus.ACTIVE },
          select: { timezone: true },
        });
        if (!cinema) throw new NotFoundException('Cinema not found.');

        // Bound the indexed UTC scan, then compare the exact local date for DST.
        const matching = date
          ? await tx.$queryRaw<{ id: string }[]>`
              SELECT s.id FROM showtimes s
              JOIN cinema_rooms r ON r.id = s.room_id
              WHERE r.cinema_id = ${cinemaId}::uuid
                AND s.starts_at > ${now}
                AND s.starts_at >= ((${date}::date - 1)::timestamp AT TIME ZONE 'UTC')
                AND s.starts_at < ((${date}::date + 2)::timestamp AT TIME ZONE 'UTC')
                AND (s.starts_at AT TIME ZONE ${postgresTimeZone(cinema.timezone)})::date = ${date}::date
            `
          : undefined;
        const where: Prisma.ShowtimeWhereInput = {
          ...publicShowtimeWhere(now, cinemaId),
          ...(matching && { id: { in: matching.map(({ id }) => id) } }),
        };
        const data = await tx.showtime.findMany({
          where,
          select: publicShowtimeFields,
          orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
        });
        const total = await tx.showtime.count({ where });
        return {
          data,
          meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async getPublic(id: string) {
    const [data] = await this.prisma.$transaction(
      [
        this.prisma.showtime.findUnique({
          where: { ...publicShowtimeWhere(new Date()), id },
          select: publicShowtimeFields,
        }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    if (!data) throw new NotFoundException('Showtime not found.');
    return { data };
  }

  async getPublicSeatMap(id: string) {
    const [showtime] = await this.prisma.$transaction(
      [
        this.prisma.showtime.findUnique({
          where: { ...publicShowtimeWhere(new Date()), id },
          select: {
            seats: {
              orderBy: [
                { seat: { rowLabel: 'asc' } },
                { seat: { seatNumber: 'asc' } },
              ],
              select: {
                seatId: true,
                status: true,
                priceMinor: true,
                currency: true,
                seat: {
                  select: { rowLabel: true, seatNumber: true, seatType: true },
                },
              },
            },
          },
        }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    if (!showtime) throw new NotFoundException('Showtime not found.');
    return {
      data: {
        showtimeId: id,
        seats: showtime.seats.map(({ seat, ...inventory }) => ({
          ...inventory,
          ...seat,
        })),
      },
    };
  }

  async list({ page, limit }: PaginationQueryDto) {
    const [data, total] = await this.prisma.$transaction([
      this.prisma.showtime.findMany({
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.showtime.count(),
    ]);
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async lockForReservation(tx: Prisma.TransactionClient, id: string) {
    const [locked] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM showtimes WHERE id = ${id}::uuid FOR UPDATE`;
    if (!locked) {
      throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Showtime not found.');
    }

    const showtime = await tx.showtime.findUnique({
      where: { ...publicShowtimeWhere(), id },
      select: { startsAt: true },
    });
    const [clock] = await tx.$queryRaw<{ now: Date }[]>`
      SELECT clock_timestamp() AS now
    `;
    if (!showtime || showtime.startsAt <= clock.now) {
      throw new ApiError(409, 'SHOWTIME_CLOSED', 'Showtime is closed.');
    }
    return { startsAt: showtime.startsAt, now: clock.now };
  }

  async create(input: CreateShowtimeDto) {
    const startsAt = parseInstant(input.startsAt);
    const endsAt = parseInstant(input.endsAt);
    validateTime(startsAt, endsAt);
    return this.prisma.$transaction(async (tx) => {
      await lockRoom(tx, input.roomId);
      const room = await tx.cinemaRoom.findUnique({
        where: { id: input.roomId },
        include: { cinema: true },
      });
      if (!room || room.cinemaId !== input.cinemaId)
        throw new NotFoundException('Room not found in this cinema.');
      if (
        room.status !== RecordStatus.ACTIVE ||
        room.cinema.status !== RecordStatus.ACTIVE
      )
        throw new ConflictException('Cinema and room must be active.');
      await requireMovie(tx, input.movieId);
      await checkOverlap(tx, input.roomId, startsAt, endsAt);
      const seats = await tx.seat.findMany({
        where: { roomId: input.roomId, isEnabled: true },
        orderBy: { id: 'asc' },
      });
      if (seats.length === 0)
        throw new ConflictException('Room has no eligible seats.');
      const data = await tx.showtime.create({
        data: {
          movieId: input.movieId,
          roomId: input.roomId,
          startsAt,
          endsAt,
        },
      });
      await tx.showtimeSeat.createMany({
        data: seats.map((seat) => ({
          showtimeId: data.id,
          seatId: seat.id,
          priceMinor: input.prices[seat.seatType],
        })),
      });
      return { data };
    });
  }

  async update(id: string, input: UpdateShowtimeDto) {
    return this.change(id, input, false);
  }

  async cancel(id: string) {
    return this.change(id, {}, true);
  }

  private async change(id: string, input: UpdateShowtimeDto, cancel: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const initial = await tx.showtime.findUnique({
        where: { id },
        select: { roomId: true },
      });
      if (!initial) throw new NotFoundException('Showtime not found.');
      await lockRoom(tx, initial.roomId);
      const [locked] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM showtimes WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked) throw new NotFoundException('Showtime not found.');
      const showtime = await tx.showtime.findUniqueOrThrow({ where: { id } });
      if (
        showtime.status !== ShowtimeStatus.SCHEDULED ||
        showtime.startsAt <= new Date()
      )
        throw new ConflictException('Showtime is closed.');
      const startsAt =
        input.startsAt === undefined
          ? showtime.startsAt
          : parseInstant(input.startsAt);
      const endsAt =
        input.endsAt === undefined
          ? showtime.endsAt
          : parseInstant(input.endsAt);
      validateTime(startsAt, endsAt);
      const scheduleChanged =
        startsAt.getTime() !== showtime.startsAt.getTime() ||
        endsAt.getTime() !== showtime.endsAt.getTime() ||
        (input.movieId !== undefined && input.movieId !== showtime.movieId);
      if (cancel || scheduleChanged) {
        await tx.$queryRaw`SELECT id FROM showtime_seats WHERE showtime_id = ${id}::uuid ORDER BY id FOR UPDATE`;
        const occupied = await tx.showtimeSeat.count({
          where: {
            showtimeId: id,
            status: { in: [InventoryStatus.HELD, InventoryStatus.BOOKED] },
          },
        });
        if (occupied)
          throw new ConflictException('Showtime has held or booked seats.');
      }
      if (input.movieId !== undefined) await requireMovie(tx, input.movieId);
      if (scheduleChanged)
        await checkOverlap(tx, showtime.roomId, startsAt, endsAt, id);
      if (input.prices) {
        const seats = await tx.showtimeSeat.findMany({
          where: { showtimeId: id, status: InventoryStatus.AVAILABLE },
          orderBy: { id: 'asc' },
          include: { seat: true },
        });
        for (const seat of seats) {
          await tx.showtimeSeat.updateMany({
            where: { id: seat.id, status: InventoryStatus.AVAILABLE },
            data: { priceMinor: input.prices[seat.seat.seatType] },
          });
        }
      }
      const data = await tx.showtime.update({
        where: { id },
        data: {
          movieId: input.movieId,
          startsAt,
          endsAt,
          ...(cancel ? { status: ShowtimeStatus.CANCELLED } : {}),
        },
      });
      return { data };
    });
  }
}

function publicShowtimeWhere(
  now?: Date,
  cinemaId?: string,
): Prisma.ShowtimeWhereInput {
  return {
    startsAt: now === undefined ? undefined : { gt: now },
    status: ShowtimeStatus.SCHEDULED,
    movie: { status: PublicationStatus.PUBLISHED },
    room: { cinemaId, cinema: { status: RecordStatus.ACTIVE } },
  };
}

function postgresTimeZone(timeZone: string): Prisma.Sql {
  if (!/^[+-]/.test(timeZone)) return Prisma.sql`${timeZone}::text`;
  // PostgreSQL uses POSIX signs for text offsets and ISO signs for intervals.
  const offset = new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions()
    .timeZone;
  return Prisma.sql`${offset}::interval`;
}

async function lockRoom(tx: Prisma.TransactionClient, roomId: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM cinema_rooms WHERE id = ${roomId}::uuid FOR NO KEY UPDATE`;
  if (!rows.length) throw new NotFoundException('Room not found.');
}

async function requireMovie(tx: Prisma.TransactionClient, movieId: string) {
  if (
    !(await tx.movie.findUnique({
      where: { id: movieId },
      select: { id: true },
    }))
  )
    throw new NotFoundException('Movie not found.');
}

async function checkOverlap(
  tx: Prisma.TransactionClient,
  roomId: string,
  startsAt: Date,
  endsAt: Date,
  excludeId?: string,
) {
  const buffer = showtimeTurnoverMinutes() * 60_000;
  const conflict = await tx.showtime.findFirst({
    where: {
      roomId,
      status: { not: ShowtimeStatus.CANCELLED },
      ...(excludeId ? { id: { not: excludeId } } : {}),
      startsAt: { lt: new Date(endsAt.getTime() + buffer) },
      endsAt: { gt: new Date(startsAt.getTime() - buffer) },
    },
    select: { id: true },
  });
  if (conflict)
    throw new ConflictException(
      'Showtime overlaps another screening or its turnover interval.',
    );
}

function parseInstant(value: string) {
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value))
    throw new BadRequestException('Showtime timestamps require a UTC offset.');
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime()))
    throw new BadRequestException('Invalid showtime timestamp.');
  return instant;
}

function validateTime(startsAt: Date, endsAt: Date) {
  if (endsAt <= startsAt)
    throw new BadRequestException('Showtime end must be after its start.');
  if (startsAt <= new Date())
    throw new BadRequestException('Showtime start must be in the future.');
}
