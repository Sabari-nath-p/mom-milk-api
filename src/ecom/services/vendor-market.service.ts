import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  ConfigureVendorMarketsDto,
  UpdateVendorMarketDto,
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

    if (dto.primaryCountryCode) {
      const primaryCode = this.normalizeCode(dto.primaryCountryCode);
      await this.ensureCountryActive(primaryCode);
      await this.prisma.vendor.update({
        where: { id: vendorId },
        data: { primaryCountryCode: primaryCode },
      });
    }

    const seen = new Set<string>();
    const results = [];
    for (const item of dto.markets) {
      const code = this.normalizeCode(item.countryCode);
      if (seen.has(code)) {
        throw new BadRequestException(`Duplicate market entry for country '${code}'`);
      }
      seen.add(code);
      results.push(await this.upsertMarket(vendorId, item));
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
}
