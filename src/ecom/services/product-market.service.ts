import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { VendorService } from "./vendor.service";
import {
  AdminApproveProductDto,
  AdminApproveProductMarketDto,
  AssignShippingProfileDto,
  CreateProductRestrictionDto,
  CreateShippingProfileDto,
  ProductInventoryItemDto,
  ProductMarketInputDto,
  UpdateProductMarketDto,
  UpdateShippingProfileDto,
} from "../dto/product-market.dto";

@Injectable()
export class ProductMarketService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vendorService: VendorService,
  ) {}

  private normalizeCode(code: string): string {
    return code.trim().toUpperCase();
  }

  private async ensureCountryActive(countryCode: string) {
    const code = this.normalizeCode(countryCode);
    const country = await this.prisma.country.findUnique({ where: { code } });
    if (!country || !country.isActive) {
      throw new BadRequestException(`Country '${code}' is not supported or is inactive`);
    }
    return country;
  }

  private async syncLegacyStockTotals(
    tx: Prisma.TransactionClient,
    productId: number,
  ) {
    const product = await tx.ecomProduct.findUnique({
      where: { id: productId },
      select: { hasVariants: true },
    });
    if (!product) return;

    const rows = await tx.productInventory.findMany({
      where: { productId, isActive: true },
      select: { variantId: true, quantity: true, reservedQuantity: true },
    });

    if (rows.length === 0) return;

    const variantTotals = new Map<number, number>();
    let baseProductTotal = 0;

    for (const row of rows) {
      const available = Math.max(0, row.quantity - row.reservedQuantity);
      if (row.variantId !== null) {
        variantTotals.set(
          row.variantId,
          (variantTotals.get(row.variantId) ?? 0) + available,
        );
      } else {
        baseProductTotal += available;
      }
    }

    for (const [variantId, total] of variantTotals.entries()) {
      await tx.ecomProductVariant.update({
        where: { id: variantId },
        data: { stock: total },
      });
    }

    const totalProductStock = product.hasVariants
      ? Array.from(variantTotals.values()).reduce((sum, n) => sum + n, 0) +
        baseProductTotal
      : baseProductTotal;

    await tx.ecomProduct.update({
      where: { id: productId },
      data: { stock: totalProductStock },
    });
  }

  // ─── Shipping Profiles (Vendor-scoped) ─────────────────────────────────────

  async listShippingProfiles(vendorId: number) {
    return this.prisma.shippingProfile.findMany({
      where: { vendorId },
      orderBy: [{ isDefault: "desc" }, { id: "asc" }],
    });
  }

  async createShippingProfile(vendorId: number, dto: CreateShippingProfileDto) {
    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.shippingProfile.updateMany({
          where: { vendorId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.shippingProfile.create({
        data: {
          vendorId,
          name: dto.name.trim(),
          description: dto.description?.trim(),
          ...(dto.defaultWeightKg !== undefined && {
            defaultWeightKg: new Prisma.Decimal(dto.defaultWeightKg.toFixed(3)),
          }),
          ...(dto.defaultLengthCm !== undefined && {
            defaultLengthCm: new Prisma.Decimal(dto.defaultLengthCm.toFixed(2)),
          }),
          ...(dto.defaultWidthCm !== undefined && {
            defaultWidthCm: new Prisma.Decimal(dto.defaultWidthCm.toFixed(2)),
          }),
          ...(dto.defaultHeightCm !== undefined && {
            defaultHeightCm: new Prisma.Decimal(dto.defaultHeightCm.toFixed(2)),
          }),
          dimensionalDivisor: dto.dimensionalDivisor ?? 5000,
          isFragile: dto.isFragile ?? false,
          isOversized: dto.isOversized ?? false,
          requiresColdChain: dto.requiresColdChain ?? false,
          hazmatClass: dto.hazmatClass?.trim(),
          handlingFee: new Prisma.Decimal((dto.handlingFee ?? 0).toFixed(2)),
          isDefault: dto.isDefault ?? false,
          isActive: dto.isActive ?? true,
        },
      });
    });
  }

  async updateShippingProfile(
    vendorId: number,
    profileId: number,
    dto: UpdateShippingProfileDto,
  ) {
    const existing = await this.prisma.shippingProfile.findUnique({
      where: { id: profileId },
    });
    if (!existing || existing.vendorId !== vendorId) {
      throw new NotFoundException(`Shipping profile #${profileId} not found`);
    }

    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.shippingProfile.updateMany({
          where: { vendorId, isDefault: true, NOT: { id: profileId } },
          data: { isDefault: false },
        });
      }

      return tx.shippingProfile.update({
        where: { id: profileId },
        data: {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.description !== undefined && {
            description: dto.description.trim(),
          }),
          ...(dto.defaultWeightKg !== undefined && {
            defaultWeightKg: new Prisma.Decimal(dto.defaultWeightKg.toFixed(3)),
          }),
          ...(dto.defaultLengthCm !== undefined && {
            defaultLengthCm: new Prisma.Decimal(dto.defaultLengthCm.toFixed(2)),
          }),
          ...(dto.defaultWidthCm !== undefined && {
            defaultWidthCm: new Prisma.Decimal(dto.defaultWidthCm.toFixed(2)),
          }),
          ...(dto.defaultHeightCm !== undefined && {
            defaultHeightCm: new Prisma.Decimal(dto.defaultHeightCm.toFixed(2)),
          }),
          ...(dto.dimensionalDivisor !== undefined && {
            dimensionalDivisor: dto.dimensionalDivisor,
          }),
          ...(dto.isFragile !== undefined && { isFragile: dto.isFragile }),
          ...(dto.isOversized !== undefined && { isOversized: dto.isOversized }),
          ...(dto.requiresColdChain !== undefined && {
            requiresColdChain: dto.requiresColdChain,
          }),
          ...(dto.hazmatClass !== undefined && {
            hazmatClass: dto.hazmatClass.trim(),
          }),
          ...(dto.handlingFee !== undefined && {
            handlingFee: new Prisma.Decimal(dto.handlingFee.toFixed(2)),
          }),
          ...(dto.isDefault !== undefined && { isDefault: dto.isDefault }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        },
      });
    });
  }

  async deleteShippingProfile(vendorId: number, profileId: number) {
    const existing = await this.prisma.shippingProfile.findUnique({
      where: { id: profileId },
    });
    if (!existing || existing.vendorId !== vendorId) {
      throw new NotFoundException(`Shipping profile #${profileId} not found`);
    }
    await this.prisma.shippingProfile.delete({ where: { id: profileId } });
    return { message: `Shipping profile #${profileId} deleted`, id: profileId };
  }

  async assignShippingProfile(
    userId: number,
    productId: number,
    dto: AssignShippingProfileDto,
  ) {
    const { vendor } = await this.vendorService.ensureVendorOwnsProduct(
      userId,
      productId,
    );

    if (dto.shippingProfileId !== undefined && dto.shippingProfileId !== null) {
      const profile = await this.prisma.shippingProfile.findUnique({
        where: { id: dto.shippingProfileId },
      });
      if (!profile || profile.vendorId !== vendor.id) {
        throw new ForbiddenException(
          "Shipping profile does not belong to your vendor account",
        );
      }
    }

    return this.prisma.ecomProduct.update({
      where: { id: productId },
      data: { shippingProfileId: dto.shippingProfileId ?? null },
      include: { shippingProfile: true },
    });
  }

  // ─── Product Markets ───────────────────────────────────────────────────────

  async listProductMarkets(productId: number) {
    const product = await this.prisma.ecomProduct.findUnique({
      where: { id: productId },
      select: { id: true },
    });
    if (!product) {
      throw new NotFoundException(`Product #${productId} not found`);
    }

    return this.prisma.productMarket.findMany({
      where: { productId },
      include: { country: true },
      orderBy: { countryCode: "asc" },
    });
  }

  async upsertProductMarkets(
    userId: number,
    productId: number,
    markets: ProductMarketInputDto[],
  ) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    return this.upsertProductMarketsInternal(productId, markets);
  }

  async upsertProductMarketsInternal(
    productId: number,
    markets: ProductMarketInputDto[],
    tx?: Prisma.TransactionClient,
  ) {
    const db = tx ?? this.prisma;
    const seen = new Set<string>();
    const results = [];

    for (const item of markets) {
      const country = await this.ensureCountryActive(item.countryCode);
      if (seen.has(country.code)) {
        throw new BadRequestException(
          `Duplicate product market for country '${country.code}'`,
        );
      }
      seen.add(country.code);

      if (
        item.maxOrderQty !== undefined &&
        item.minOrderQty !== undefined &&
        item.maxOrderQty < item.minOrderQty
      ) {
        throw new BadRequestException(
          `maxOrderQty cannot be less than minOrderQty for '${country.code}'`,
        );
      }

      const currency = item.currency
        ? this.normalizeCode(item.currency)
        : country.currencyCode;

      const saved = await db.productMarket.upsert({
        where: {
          productId_countryCode: { productId, countryCode: country.code },
        },
        update: {
          price: new Prisma.Decimal(item.price.toFixed(2)),
          ...(item.compareAtPrice !== undefined && {
            compareAtPrice: new Prisma.Decimal(item.compareAtPrice.toFixed(2)),
          }),
          currency,
          ...(item.isActive !== undefined && { isActive: item.isActive }),
          ...(item.isAvailable !== undefined && {
            isAvailable: item.isAvailable,
          }),
          ...(item.minOrderQty !== undefined && {
            minOrderQty: item.minOrderQty,
          }),
          ...(item.maxOrderQty !== undefined && {
            maxOrderQty: item.maxOrderQty,
          }),
        },
        create: {
          productId,
          countryCode: country.code,
          price: new Prisma.Decimal(item.price.toFixed(2)),
          ...(item.compareAtPrice !== undefined && {
            compareAtPrice: new Prisma.Decimal(item.compareAtPrice.toFixed(2)),
          }),
          currency,
          isActive: item.isActive ?? true,
          isAvailable: item.isAvailable ?? true,
          minOrderQty: item.minOrderQty ?? 1,
          maxOrderQty: item.maxOrderQty,
        },
        include: { country: true },
      });

      results.push(saved);
    }

    return results;
  }

  async updateProductMarket(
    userId: number,
    productId: number,
    countryCode: string,
    dto: UpdateProductMarketDto,
  ) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    const code = this.normalizeCode(countryCode);

    const existing = await this.prisma.productMarket.findUnique({
      where: { productId_countryCode: { productId, countryCode: code } },
    });
    if (!existing) {
      throw new NotFoundException(
        `Market '${code}' is not configured for product #${productId}`,
      );
    }

    return this.prisma.productMarket.update({
      where: { id: existing.id },
      data: {
        ...(dto.price !== undefined && {
          price: new Prisma.Decimal(dto.price.toFixed(2)),
        }),
        ...(dto.compareAtPrice !== undefined && {
          compareAtPrice: new Prisma.Decimal(dto.compareAtPrice.toFixed(2)),
        }),
        ...(dto.currency !== undefined && {
          currency: this.normalizeCode(dto.currency),
        }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        ...(dto.isAvailable !== undefined && { isAvailable: dto.isAvailable }),
        ...(dto.minOrderQty !== undefined && { minOrderQty: dto.minOrderQty }),
        ...(dto.maxOrderQty !== undefined && { maxOrderQty: dto.maxOrderQty }),
      },
      include: { country: true },
    });
  }

  async deleteProductMarket(
    userId: number,
    productId: number,
    countryCode: string,
  ) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    const code = this.normalizeCode(countryCode);
    const existing = await this.prisma.productMarket.findUnique({
      where: { productId_countryCode: { productId, countryCode: code } },
    });
    if (!existing) {
      throw new NotFoundException(
        `Market '${code}' not found for product #${productId}`,
      );
    }
    await this.prisma.productMarket.delete({ where: { id: existing.id } });
    return { message: `Market '${code}' deleted for product #${productId}` };
  }

  // ─── Multi-Warehouse Inventory ─────────────────────────────────────────────

  async getProductInventory(userId: number, productId: number) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    return this.prisma.productInventory.findMany({
      where: { productId },
      include: { warehouse: true, variant: true },
      orderBy: [{ warehouseId: "asc" }, { variantKey: "asc" }],
    });
  }

  async upsertProductInventories(
    userId: number,
    productId: number,
    inventories: ProductInventoryItemDto[],
  ) {
    const { vendor } = await this.vendorService.ensureVendorOwnsProduct(
      userId,
      productId,
    );
    return this.prisma.$transaction((tx) =>
      this.upsertProductInventoriesInternal(
        productId,
        vendor.id,
        inventories,
        tx,
      ),
    );
  }

  async upsertProductInventoriesInternal(
    productId: number,
    vendorId: number,
    inventories: ProductInventoryItemDto[],
    tx: Prisma.TransactionClient,
  ) {
    const variants = await tx.ecomProductVariant.findMany({
      where: { productId },
      select: { id: true, sku: true },
    });
    const variantById = new Map(variants.map((v) => [v.id, v]));
    const variantBySku = new Map(
      variants.filter((v) => v.sku).map((v) => [v.sku!, v]),
    );

    const saved = [];
    for (const item of inventories) {
      const warehouse = await tx.vendorWarehouse.findUnique({
        where: { id: item.warehouseId },
      });
      if (!warehouse || warehouse.vendorId !== vendorId) {
        throw new ForbiddenException(
          `Warehouse #${item.warehouseId} does not belong to vendor`,
        );
      }

      let resolvedVariantId: number | null = null;
      if (item.variantId !== undefined) {
        if (!variantById.has(item.variantId)) {
          throw new BadRequestException(
            `Variant #${item.variantId} does not belong to product #${productId}`,
          );
        }
        resolvedVariantId = item.variantId;
      } else if (item.variantSku) {
        const matched = variantBySku.get(item.variantSku);
        if (!matched) {
          throw new BadRequestException(
            `Variant with SKU '${item.variantSku}' not found on product #${productId}`,
          );
        }
        resolvedVariantId = matched.id;
      }

      const variantKey = resolvedVariantId ?? 0;

      const row = await tx.productInventory.upsert({
        where: {
          warehouseId_productId_variantKey: {
            warehouseId: item.warehouseId,
            productId,
            variantKey,
          },
        },
        update: {
          variantId: resolvedVariantId,
          ...(item.sku !== undefined && { sku: item.sku }),
          quantity: item.quantity,
          ...(item.reservedQuantity !== undefined && {
            reservedQuantity: item.reservedQuantity,
          }),
          ...(item.lowStockThreshold !== undefined && {
            lowStockThreshold: item.lowStockThreshold,
          }),
          ...(item.isActive !== undefined && { isActive: item.isActive }),
        },
        create: {
          warehouseId: item.warehouseId,
          productId,
          variantId: resolvedVariantId,
          variantKey,
          sku: item.sku,
          quantity: item.quantity,
          reservedQuantity: item.reservedQuantity ?? 0,
          lowStockThreshold: item.lowStockThreshold ?? 5,
          isActive: item.isActive ?? true,
        },
        include: { warehouse: true, variant: true },
      });

      saved.push(row);
    }

    await this.syncLegacyStockTotals(tx, productId);
    return saved;
  }

  // ─── Product Restrictions ──────────────────────────────────────────────────

  async listProductRestrictions(userId: number, productId: number) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    return this.prisma.productRestriction.findMany({
      where: { productId },
      orderBy: [{ countryCode: "asc" }, { id: "asc" }],
    });
  }

  async addProductRestriction(
    userId: number,
    productId: number,
    dto: CreateProductRestrictionDto,
  ) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    const country = await this.ensureCountryActive(dto.countryCode);

    return this.prisma.productRestriction.create({
      data: {
        productId,
        countryCode: country.code,
        regionCode: dto.regionCode?.trim(),
        cityName: dto.cityName?.trim(),
        postalCode: dto.postalCode?.trim(),
        restrictionType: dto.restrictionType?.trim() || "RESTRICTED",
        reason: dto.reason?.trim(),
        isActive: dto.isActive ?? true,
      },
    });
  }

  async deleteProductRestriction(
    userId: number,
    productId: number,
    restrictionId: number,
  ) {
    await this.vendorService.ensureVendorOwnsProduct(userId, productId);
    const existing = await this.prisma.productRestriction.findUnique({
      where: { id: restrictionId },
    });
    if (!existing || existing.productId !== productId) {
      throw new NotFoundException(
        `Restriction #${restrictionId} not found on product #${productId}`,
      );
    }
    await this.prisma.productRestriction.delete({
      where: { id: restrictionId },
    });
    return {
      message: `Restriction #${restrictionId} removed`,
      id: restrictionId,
    };
  }

  // ─── Admin Approvals ───────────────────────────────────────────────────────

  async adminUpdateProductApproval(
    productId: number,
    dto: AdminApproveProductDto,
  ) {
    const product = await this.prisma.ecomProduct.findUnique({
      where: { id: productId },
    });
    if (!product) throw new NotFoundException(`Product #${productId} not found`);

    return this.prisma.ecomProduct.update({
      where: { id: productId },
      data: {
        approvalStatus: dto.approvalStatus,
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      },
    });
  }

  async adminUpdateProductMarketApproval(
    productId: number,
    countryCode: string,
    dto: AdminApproveProductMarketDto,
  ) {
    const code = this.normalizeCode(countryCode);
    const market = await this.prisma.productMarket.findUnique({
      where: { productId_countryCode: { productId, countryCode: code } },
    });
    if (!market) {
      throw new NotFoundException(
        `Product market '${code}' not found for product #${productId}`,
      );
    }

    return this.prisma.productMarket.update({
      where: { id: market.id },
      data: {
        approvalStatus: dto.approvalStatus,
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        ...(dto.isAvailable !== undefined && { isAvailable: dto.isAvailable }),
      },
      include: { country: true },
    });
  }
}
