import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DeliveryCoverageLevel } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import {
  ConfigureVendorMarketsDto,
  CreateDeliveryExclusionDto,
  CreateDeliveryZoneDto,
  CreateVendorWarehouseDto,
  UpdateDeliveryExclusionDto,
  UpdateDeliveryZoneDto,
  UpdateVendorMarketDto,
  UpdateVendorWarehouseDto,
  UpsertVendorMarketDto,
} from "../dto/vendor-market.dto";

@Injectable()
export class VendorMarketService {
  constructor(private readonly prisma: PrismaService) {}

  private normalizeCode(code: string): string {
    return code.trim().toUpperCase();
  }

  private async ensureCountryActive(countryCode: string) {
    const code = this.normalizeCode(countryCode);
    const country = await this.prisma.country.findUnique({ where: { code } });
    if (!country) {
      throw new NotFoundException(`Country '${code}' is not configured`);
    }
    if (!country.isActive) {
      throw new BadRequestException(`Country '${code}' is inactive`);
    }
    return country;
  }

  private validateCoverageShape(dto: {
    coverageLevel?: DeliveryCoverageLevel;
    adminDivisionId?: number;
    regionCode?: string;
    cityId?: number;
    cityName?: string;
    postalCode?: string;
    postalCodeStart?: string;
    postalCodeEnd?: string;
  }) {
    const level = dto.coverageLevel;
    if (!level) return;

    if (level === DeliveryCoverageLevel.REGION && !dto.regionCode && !dto.adminDivisionId) {
      throw new BadRequestException(
        "regionCode or adminDivisionId is required when coverageLevel is REGION",
      );
    }
    if (level === DeliveryCoverageLevel.CITY && !dto.cityName && !dto.cityId) {
      throw new BadRequestException(
        "cityName or cityId is required when coverageLevel is CITY",
      );
    }
    if (level === DeliveryCoverageLevel.POSTAL_CODE && !dto.postalCode) {
      throw new BadRequestException(
        "postalCode is required when coverageLevel is POSTAL_CODE",
      );
    }
    if (
      level === DeliveryCoverageLevel.POSTAL_RANGE &&
      (!dto.postalCodeStart || !dto.postalCodeEnd)
    ) {
      throw new BadRequestException(
        "postalCodeStart and postalCodeEnd are required when coverageLevel is POSTAL_RANGE",
      );
    }
  }

  // ─── Vendor Operating Markets ──────────────────────────────────────────────

  async listMarkets(vendorId: number) {
    return this.prisma.vendorMarket.findMany({
      where: { vendorId },
      include: { country: true },
      orderBy: [{ isPrimary: "desc" }, { countryCode: "asc" }],
    });
  }

  async configureMarkets(vendorId: number, dto: ConfigureVendorMarketsDto) {
    if (!dto.markets || dto.markets.length === 0) {
      throw new BadRequestException("At least one market configuration is required");
    }

    const primaryCode = dto.primaryCountryCode
      ? this.normalizeCode(dto.primaryCountryCode)
      : undefined;

    if (primaryCode) {
      await this.ensureCountryActive(primaryCode);
    }

    const seen = new Set<string>();
    const results = [];
    for (const item of dto.markets) {
      const code = this.normalizeCode(item.countryCode);
      if (seen.has(code)) {
        throw new BadRequestException(`Duplicate market entry for country '${code}'`);
      }
      seen.add(code);
      const saved = await this.upsertMarket(vendorId, {
        ...item,
        isPrimary: primaryCode ? code === primaryCode : item.isPrimary,
      });
      results.push(saved);
    }

    if (primaryCode) {
      await this.prisma.vendor.update({
        where: { id: vendorId },
        data: { primaryCountryCode: primaryCode },
      });
    }

    return results;
  }

  async upsertMarket(vendorId: number, dto: UpsertVendorMarketDto) {
    const country = await this.ensureCountryActive(dto.countryCode);
    const currency = dto.defaultCurrency
      ? this.normalizeCode(dto.defaultCurrency)
      : country.currencyCode;

    return this.prisma.$transaction(async (tx) => {
      if (dto.isPrimary) {
        await tx.vendorMarket.updateMany({
          where: { vendorId, isPrimary: true },
          data: { isPrimary: false },
        });
        await tx.vendor.update({
          where: { id: vendorId },
          data: { primaryCountryCode: country.code },
        });
      }

      return tx.vendorMarket.upsert({
        where: {
          vendorId_countryCode: {
            vendorId,
            countryCode: country.code,
          },
        },
        update: {
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
          ...(dto.isPrimary !== undefined && { isPrimary: dto.isPrimary }),
          defaultCurrency: currency,
        },
        create: {
          vendorId,
          countryCode: country.code,
          isActive: dto.isActive ?? true,
          isPrimary: dto.isPrimary ?? false,
          defaultCurrency: currency,
        },
        include: { country: true },
      });
    });
  }

  async updateMarket(
    vendorId: number,
    countryCode: string,
    dto: UpdateVendorMarketDto,
  ) {
    const code = this.normalizeCode(countryCode);
    const existing = await this.prisma.vendorMarket.findUnique({
      where: { vendorId_countryCode: { vendorId, countryCode: code } },
    });
    if (!existing) {
      throw new NotFoundException(`Vendor market '${code}' not found`);
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.isPrimary) {
        await tx.vendorMarket.updateMany({
          where: { vendorId, isPrimary: true },
          data: { isPrimary: false },
        });
        await tx.vendor.update({
          where: { id: vendorId },
          data: { primaryCountryCode: code },
        });
      }

      return tx.vendorMarket.update({
        where: { id: existing.id },
        data: {
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
          ...(dto.isPrimary !== undefined && { isPrimary: dto.isPrimary }),
          ...(dto.defaultCurrency !== undefined && {
            defaultCurrency: this.normalizeCode(dto.defaultCurrency),
          }),
        },
        include: { country: true },
      });
    });
  }

  async deleteMarket(vendorId: number, countryCode: string) {
    const code = this.normalizeCode(countryCode);
    const existing = await this.prisma.vendorMarket.findUnique({
      where: { vendorId_countryCode: { vendorId, countryCode: code } },
    });
    if (!existing) {
      throw new NotFoundException(`Vendor market '${code}' not found`);
    }
    await this.prisma.vendorMarket.delete({ where: { id: existing.id } });
    return { message: `Market '${code}' removed`, countryCode: code };
  }

  // ─── Vendor Warehouses ─────────────────────────────────────────────────────

  async listWarehouses(vendorId: number) {
    return this.prisma.vendorWarehouse.findMany({
      where: { vendorId },
      orderBy: [{ isDefault: "desc" }, { id: "asc" }],
    });
  }

  async createWarehouse(vendorId: number, dto: CreateVendorWarehouseDto) {
    const country = await this.ensureCountryActive(dto.countryCode);
    const code = dto.code.trim().toUpperCase();

    const dup = await this.prisma.vendorWarehouse.findUnique({
      where: { vendorId_code: { vendorId, code } },
    });
    if (dup) {
      throw new ConflictException(`Warehouse code '${code}' already exists`);
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.vendorWarehouse.updateMany({
          where: { vendorId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.vendorWarehouse.create({
        data: {
          vendorId,
          name: dto.name.trim(),
          code,
          countryCode: country.code,
          regionCode: dto.regionCode?.trim(),
          cityName: dto.cityName?.trim(),
          postalCode: dto.postalCode?.trim(),
          addressLine1: dto.addressLine1.trim(),
          addressLine2: dto.addressLine2?.trim(),
          latitude: dto.latitude,
          longitude: dto.longitude,
          isDefault: dto.isDefault ?? false,
          isActive: dto.isActive ?? true,
        },
      });
    });
  }

  async updateWarehouse(
    vendorId: number,
    warehouseId: number,
    dto: UpdateVendorWarehouseDto,
  ) {
    const existing = await this.prisma.vendorWarehouse.findUnique({
      where: { id: warehouseId },
    });
    if (!existing || existing.vendorId !== vendorId) {
      throw new NotFoundException(`Warehouse #${warehouseId} not found`);
    }

    const countryCode = dto.countryCode
      ? (await this.ensureCountryActive(dto.countryCode)).code
      : existing.countryCode;

    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.vendorWarehouse.updateMany({
          where: { vendorId, isDefault: true, NOT: { id: warehouseId } },
          data: { isDefault: false },
        });
      }

      return tx.vendorWarehouse.update({
        where: { id: warehouseId },
        data: {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.code !== undefined && { code: dto.code.trim().toUpperCase() }),
          countryCode,
          ...(dto.regionCode !== undefined && { regionCode: dto.regionCode.trim() }),
          ...(dto.cityName !== undefined && { cityName: dto.cityName.trim() }),
          ...(dto.postalCode !== undefined && { postalCode: dto.postalCode.trim() }),
          ...(dto.addressLine1 !== undefined && {
            addressLine1: dto.addressLine1.trim(),
          }),
          ...(dto.addressLine2 !== undefined && {
            addressLine2: dto.addressLine2.trim(),
          }),
          ...(dto.latitude !== undefined && { latitude: dto.latitude }),
          ...(dto.longitude !== undefined && { longitude: dto.longitude }),
          ...(dto.isDefault !== undefined && { isDefault: dto.isDefault }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        },
      });
    });
  }

  async deleteWarehouse(vendorId: number, warehouseId: number) {
    const existing = await this.prisma.vendorWarehouse.findUnique({
      where: { id: warehouseId },
    });
    if (!existing || existing.vendorId !== vendorId) {
      throw new NotFoundException(`Warehouse #${warehouseId} not found`);
    }
    await this.prisma.vendorWarehouse.delete({ where: { id: warehouseId } });
    return { message: `Warehouse #${warehouseId} deleted`, id: warehouseId };
  }

  // ─── Delivery Zones & Exclusions ───────────────────────────────────────────

  async listDeliveryZones(vendorId: number, countryCode?: string) {
    return this.prisma.vendorDeliveryZone.findMany({
      where: {
        vendorId,
        ...(countryCode && { countryCode: this.normalizeCode(countryCode) }),
      },
      include: { adminDivision: true, city: true },
      orderBy: [{ countryCode: "asc" }, { priority: "desc" }, { id: "asc" }],
    });
  }

  async createDeliveryZone(vendorId: number, dto: CreateDeliveryZoneDto) {
    const country = await this.ensureCountryActive(dto.countryCode);
    this.validateCoverageShape(dto);

    return this.prisma.vendorDeliveryZone.create({
      data: {
        vendorId,
        countryCode: country.code,
        coverageLevel: dto.coverageLevel,
        adminDivisionId: dto.adminDivisionId,
        regionCode: dto.regionCode?.trim(),
        cityId: dto.cityId,
        cityName: dto.cityName?.trim(),
        postalCode: dto.postalCode?.trim(),
        postalCodeStart: dto.postalCodeStart?.trim(),
        postalCodeEnd: dto.postalCodeEnd?.trim(),
        isActive: dto.isActive ?? true,
        priority: dto.priority ?? 0,
      },
      include: { adminDivision: true, city: true },
    });
  }

  async updateDeliveryZone(
    vendorId: number,
    zoneId: number,
    dto: UpdateDeliveryZoneDto,
  ) {
    const existing = await this.prisma.vendorDeliveryZone.findUnique({
      where: { id: zoneId },
    });
    if (!existing || existing.vendorId !== vendorId) {
      throw new NotFoundException(`Delivery zone #${zoneId} not found`);
    }

    const countryCode = dto.countryCode
      ? (await this.ensureCountryActive(dto.countryCode)).code
      : existing.countryCode;

    this.validateCoverageShape({
      coverageLevel: dto.coverageLevel ?? existing.coverageLevel,
      adminDivisionId: dto.adminDivisionId ?? existing.adminDivisionId ?? undefined,
      regionCode: dto.regionCode ?? existing.regionCode ?? undefined,
      cityId: dto.cityId ?? existing.cityId ?? undefined,
      cityName: dto.cityName ?? existing.cityName ?? undefined,
      postalCode: dto.postalCode ?? existing.postalCode ?? undefined,
      postalCodeStart:
        dto.postalCodeStart ?? existing.postalCodeStart ?? undefined,
      postalCodeEnd: dto.postalCodeEnd ?? existing.postalCodeEnd ?? undefined,
    });

    return this.prisma.vendorDeliveryZone.update({
      where: { id: zoneId },
      data: {
        countryCode,
        ...(dto.coverageLevel !== undefined && {
          coverageLevel: dto.coverageLevel,
        }),
        ...(dto.adminDivisionId !== undefined && {
          adminDivisionId: dto.adminDivisionId,
        }),
        ...(dto.regionCode !== undefined && { regionCode: dto.regionCode.trim() }),
        ...(dto.cityId !== undefined && { cityId: dto.cityId }),
        ...(dto.cityName !== undefined && { cityName: dto.cityName.trim() }),
        ...(dto.postalCode !== undefined && { postalCode: dto.postalCode.trim() }),
        ...(dto.postalCodeStart !== undefined && {
          postalCodeStart: dto.postalCodeStart.trim(),
        }),
        ...(dto.postalCodeEnd !== undefined && {
          postalCodeEnd: dto.postalCodeEnd.trim(),
        }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        ...(dto.priority !== undefined && { priority: dto.priority }),
      },
      include: { adminDivision: true, city: true },
    });
  }

  async deleteDeliveryZone(vendorId: number, zoneId: number) {
    const existing = await this.prisma.vendorDeliveryZone.findUnique({
      where: { id: zoneId },
    });
    if (!existing || existing.vendorId !== vendorId) {
      throw new NotFoundException(`Delivery zone #${zoneId} not found`);
    }
    await this.prisma.vendorDeliveryZone.delete({ where: { id: zoneId } });
    return { message: `Delivery zone #${zoneId} deleted`, id: zoneId };
  }

  async listDeliveryExclusions(vendorId: number, countryCode?: string) {
    return this.prisma.vendorDeliveryExclusion.findMany({
      where: {
        vendorId,
        ...(countryCode && { countryCode: this.normalizeCode(countryCode) }),
      },
      include: { adminDivision: true, city: true },
      orderBy: [{ countryCode: "asc" }, { id: "asc" }],
    });
  }

  async createDeliveryExclusion(
    vendorId: number,
    dto: CreateDeliveryExclusionDto,
  ) {
    const country = await this.ensureCountryActive(dto.countryCode);
    this.validateCoverageShape(dto);

    return this.prisma.vendorDeliveryExclusion.create({
      data: {
        vendorId,
        countryCode: country.code,
        coverageLevel: dto.coverageLevel,
        adminDivisionId: dto.adminDivisionId,
        regionCode: dto.regionCode?.trim(),
        cityId: dto.cityId,
        cityName: dto.cityName?.trim(),
        postalCode: dto.postalCode?.trim(),
        postalCodeStart: dto.postalCodeStart?.trim(),
        postalCodeEnd: dto.postalCodeEnd?.trim(),
        reason: dto.reason?.trim(),
        isActive: dto.isActive ?? true,
      },
      include: { adminDivision: true, city: true },
    });
  }

  async updateDeliveryExclusion(
    vendorId: number,
    exclusionId: number,
    dto: UpdateDeliveryExclusionDto,
  ) {
    const existing = await this.prisma.vendorDeliveryExclusion.findUnique({
      where: { id: exclusionId },
    });
    if (!existing || existing.vendorId !== vendorId) {
      throw new NotFoundException(
        `Delivery exclusion #${exclusionId} not found`,
      );
    }

    const countryCode = dto.countryCode
      ? (await this.ensureCountryActive(dto.countryCode)).code
      : existing.countryCode;

    this.validateCoverageShape({
      coverageLevel: dto.coverageLevel ?? existing.coverageLevel,
      adminDivisionId: dto.adminDivisionId ?? existing.adminDivisionId ?? undefined,
      regionCode: dto.regionCode ?? existing.regionCode ?? undefined,
      cityId: dto.cityId ?? existing.cityId ?? undefined,
      cityName: dto.cityName ?? existing.cityName ?? undefined,
      postalCode: dto.postalCode ?? existing.postalCode ?? undefined,
      postalCodeStart:
        dto.postalCodeStart ?? existing.postalCodeStart ?? undefined,
      postalCodeEnd: dto.postalCodeEnd ?? existing.postalCodeEnd ?? undefined,
    });

    return this.prisma.vendorDeliveryExclusion.update({
      where: { id: exclusionId },
      data: {
        countryCode,
        ...(dto.coverageLevel !== undefined && {
          coverageLevel: dto.coverageLevel,
        }),
        ...(dto.adminDivisionId !== undefined && {
          adminDivisionId: dto.adminDivisionId,
        }),
        ...(dto.regionCode !== undefined && { regionCode: dto.regionCode.trim() }),
        ...(dto.cityId !== undefined && { cityId: dto.cityId }),
        ...(dto.cityName !== undefined && { cityName: dto.cityName.trim() }),
        ...(dto.postalCode !== undefined && { postalCode: dto.postalCode.trim() }),
        ...(dto.postalCodeStart !== undefined && {
          postalCodeStart: dto.postalCodeStart.trim(),
        }),
        ...(dto.postalCodeEnd !== undefined && {
          postalCodeEnd: dto.postalCodeEnd.trim(),
        }),
        ...(dto.reason !== undefined && { reason: dto.reason.trim() }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      },
      include: { adminDivision: true, city: true },
    });
  }

  async deleteDeliveryExclusion(vendorId: number, exclusionId: number) {
    const existing = await this.prisma.vendorDeliveryExclusion.findUnique({
      where: { id: exclusionId },
    });
    if (!existing || existing.vendorId !== vendorId) {
      throw new NotFoundException(
        `Delivery exclusion #${exclusionId} not found`,
      );
    }
    await this.prisma.vendorDeliveryExclusion.delete({
      where: { id: exclusionId },
    });
    return {
      message: `Delivery exclusion #${exclusionId} deleted`,
      id: exclusionId,
    };
  }
}
