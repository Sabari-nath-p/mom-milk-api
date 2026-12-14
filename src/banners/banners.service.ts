import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Banner, BannerPlacement } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  AdminBannerQueryDto,
  CreateBannerDto,
  GetAppBannersQueryDto,
  UpdateBannerDto,
} from "./dto/banner.dto";

@Injectable()
export class BannersService {
  private readonly logger = new Logger(BannersService.name);

  constructor(private readonly prisma: PrismaService) {}

  // ─── App / Public Endpoints ───────────────────────────────────────────────

  async getActiveBanners(query: GetAppBannersQueryDto = {}) {
    const { placement, userType, limit, track = true } = query;
    const now = new Date();

    const andConditions: any[] = [
      { OR: [{ startDate: null }, { startDate: { lte: now } }] },
      { OR: [{ endDate: null }, { endDate: { gte: now } }] },
    ];

    if (userType) {
      andConditions.push({
        OR: [{ targetUserType: null }, { targetUserType: userType }],
      });
    }

    const where: any = {
      isActive: true,
      AND: andConditions,
      ...(placement && placement !== BannerPlacement.ALL
        ? { placement: { in: [placement, BannerPlacement.ALL] } }
        : placement === BannerPlacement.ALL
          ? { placement: BannerPlacement.ALL }
          : {}),
    };

    const banners = await this.prisma.banner.findMany({
      where,
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      ...(limit !== undefined && { take: limit }),
    });

    if (track && banners.length > 0) {
      const ids = banners.map((b) => b.id);
      this.prisma.banner
        .updateMany({
          where: { id: { in: ids } },
          data: { impressions: { increment: 1 } },
        })
        .catch((err) =>
          this.logger.warn("Failed to increment banner impressions:", err),
        );
    }

    return {
      data: banners,
      total: banners.length,
    };
  }

  async getActiveBannerById(id: number) {
    const now = new Date();
    const banner = await this.prisma.banner.findFirst({
      where: {
        id,
        isActive: true,
        AND: [
          { OR: [{ startDate: null }, { startDate: { lte: now } }] },
          { OR: [{ endDate: null }, { endDate: { gte: now } }] },
        ],
      },
    });
    if (!banner) {
      throw new NotFoundException("Banner not found or inactive");
    }
    return banner;
  }

  async trackImpression(id: number) {
    await this.findBannerOrThrow(id);
    const updated = await this.prisma.banner.update({
      where: { id },
      data: { impressions: { increment: 1 } },
      select: { id: true, impressions: true },
    });

    return {
      success: true,
      bannerId: updated.id,
      impressions: updated.impressions,
    };
  }

  async trackClick(id: number) {
    await this.findBannerOrThrow(id);
    const updated = await this.prisma.banner.update({
      where: { id },
      data: { clicks: { increment: 1 } },
      select: {
        id: true,
        clicks: true,
        targetType: true,
        actionUrl: true,
        targetId: true,
      },
    });

    return {
      success: true,
      bannerId: updated.id,
      targetType: updated.targetType,
      actionUrl: updated.actionUrl,
      targetId: updated.targetId,
      clicks: updated.clicks,
    };
  }

  // ─── Admin Management ─────────────────────────────────────────────────────

  async create(dto: CreateBannerDto) {
    const start = dto.startDate ? this.parseDateOrThrow(dto.startDate) : null;
    const end = dto.endDate ? this.parseDateOrThrow(dto.endDate) : null;
    this.validateDateOrder(start, end);

    const { startDate, endDate, ...rest } = dto;
    const banner = await this.prisma.banner.create({
      data: {
        ...rest,
        title: dto.title.trim(),
        imageUrl: dto.imageUrl.trim(),
        ...(dto.mobileImageUrl !== undefined && {
          mobileImageUrl: dto.mobileImageUrl?.trim() || null,
        }),
        ...(start && { startDate: start }),
        ...(end && { endDate: end }),
      },
    });

    return this.formatAdminBanner(banner);
  }

  async adminFindAll(query: AdminBannerQueryDto = {}) {
    const { placement, isActive, search, page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;
    const term = search?.trim();

    const where: any = {
      ...(placement !== undefined && { placement }),
      ...(isActive !== undefined && { isActive }),
      ...(term && {
        OR: [
          { title: { contains: term } },
          { subtitle: { contains: term } },
        ],
      }),
    };

    const [banners, total] = await Promise.all([
      this.prisma.banner.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      }),
      this.prisma.banner.count({ where }),
    ]);

    return {
      data: banners.map((b) => this.formatAdminBanner(b)),
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    };
  }

  async adminFindOne(id: number) {
    const banner = await this.findBannerOrThrow(id);
    return this.formatAdminBanner(banner);
  }

  async update(id: number, dto: UpdateBannerDto) {
    const existing = await this.findBannerOrThrow(id);

    const nextStart =
      dto.startDate !== undefined
        ? dto.startDate
          ? this.parseDateOrThrow(dto.startDate)
          : null
        : existing.startDate;
    const nextEnd =
      dto.endDate !== undefined
        ? dto.endDate
          ? this.parseDateOrThrow(dto.endDate)
          : null
        : existing.endDate;

    this.validateDateOrder(nextStart, nextEnd);

    const { startDate, endDate, ...rest } = dto;
    const updated = await this.prisma.banner.update({
      where: { id },
      data: {
        ...rest,
        ...(dto.title !== undefined && { title: dto.title.trim() }),
        ...(dto.imageUrl !== undefined && { imageUrl: dto.imageUrl.trim() }),
        ...(dto.mobileImageUrl !== undefined && {
          mobileImageUrl: dto.mobileImageUrl?.trim() || null,
        }),
        ...(dto.startDate !== undefined && { startDate: nextStart }),
        ...(dto.endDate !== undefined && { endDate: nextEnd }),
      },
    });

    return this.formatAdminBanner(updated);
  }

  async toggleStatus(id: number, isActive: boolean) {
    await this.findBannerOrThrow(id);
    const updated = await this.prisma.banner.update({
      where: { id },
      data: { isActive },
    });
    return this.formatAdminBanner(updated);
  }

  async remove(id: number) {
    await this.findBannerOrThrow(id);
    await this.prisma.banner.delete({ where: { id } });
    return { success: true, message: "Banner deleted successfully" };
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  private async findBannerOrThrow(id: number): Promise<Banner> {
    const banner = await this.prisma.banner.findUnique({ where: { id } });
    if (!banner) {
      throw new NotFoundException("Banner not found");
    }
    return banner;
  }

  private parseDateOrThrow(value: string): Date {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`Invalid date string: ${value}`);
    }
    return parsed;
  }

  private validateDateOrder(start: Date | null, end: Date | null) {
    if (start && end && start > end) {
      throw new BadRequestException("startDate cannot be after endDate");
    }
  }

  private formatAdminBanner(banner: Banner) {
    const ctr =
      banner.impressions > 0
        ? +((banner.clicks / banner.impressions) * 100).toFixed(2)
        : 0;
    return {
      ...banner,
      ctr,
    };
  }
}
