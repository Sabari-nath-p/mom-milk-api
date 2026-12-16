import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  Prisma,
  ProductApprovalStatus,
  VendorApprovalStatus,
} from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { VendorService } from "./vendor.service";
import {
  AdminApproveProductDto,
  AdminApproveProductMarketDto,
  ProductMarketInputDto,
  UpdateProductMarketDto,
} from "../dto/product-market.dto";

export type MarketAvailabilityReason =
  | "AVAILABLE"
  | "COUNTRY_NOT_SELECTED"
  | "INVALID_COUNTRY"
  | "PRODUCT_NOT_FOUND"
  | "PRODUCT_INACTIVE"
  | "PRODUCT_UNAPPROVED"
  | "VENDOR_INACTIVE"
  | "VENDOR_UNAPPROVED"
  | "VENDOR_MARKET_INACTIVE"
  | "MARKET_NOT_AVAILABLE"
  | "MARKET_UNAPPROVED"
  | "MIN_ORDER_QTY_NOT_MET"
  | "MAX_ORDER_QTY_EXCEEDED"
  | "OUT_OF_STOCK";

export interface ProductMarketAvailabilityResult {
  available: boolean;
  reason: MarketAvailabilityReason;
  message: string;
  productId: number;
  variantId?: number | null;
  vendorId?: number;
  countryCode?: string;
  availableStock?: number;
  marketPrice?: string;
  marketPriceNumber?: number;
  currency?: string;
}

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
      throw new BadRequestException(
        `Country '${code}' is not supported or is inactive`,
      );
    }
    return country;
  }

  // ─── Product Market Configuration ──────────────────────────────────────────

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

  // ─── Simplified Country Market Availability & Pricing Checks ───────────────

  private fail(
    productId: number,
    reason: MarketAvailabilityReason,
    message: string,
    extra: Partial<ProductMarketAvailabilityResult> = {},
  ): ProductMarketAvailabilityResult {
    return {
      available: false,
      reason,
      message,
      productId,
      ...extra,
    };
  }

  async checkProductAvailability(input: {
    productId: number;
    countryCode?: string;
    variantId?: number | null;
    quantity?: number;
  }): Promise<ProductMarketAvailabilityResult> {
    const quantity = input.quantity ?? 1;
    const code = input.countryCode ? this.normalizeCode(input.countryCode) : "";

    if (!code) {
      return this.fail(
        input.productId,
        "COUNTRY_NOT_SELECTED",
        "Please select a country to verify product availability and local price",
        { variantId: input.variantId },
      );
    }

    const country = await this.prisma.country.findUnique({
      where: { code },
    });
    if (!country || !country.isActive) {
      return this.fail(
        input.productId,
        "INVALID_COUNTRY",
        `Country '${code}' is not supported or is inactive`,
        { variantId: input.variantId, countryCode: code },
      );
    }

    const product = await this.prisma.ecomProduct.findUnique({
      where: { id: input.productId },
      include: {
        variants: true,
        markets: { where: { countryCode: code } },
        vendor: {
          include: {
            markets: { where: { isActive: true } },
          },
        },
      },
    });

    if (!product) {
      return this.fail(
        input.productId,
        "PRODUCT_NOT_FOUND",
        `Product #${input.productId} not found`,
        { variantId: input.variantId, countryCode: code },
      );
    }

    return this.evaluateLoadedProduct(product, code, input.variantId, quantity);
  }

  async checkProductsAvailabilityBatch(
    productIds: number[],
    countryCode?: string,
  ): Promise<Map<number, ProductMarketAvailabilityResult>> {
    const resultMap = new Map<number, ProductMarketAvailabilityResult>();
    if (productIds.length === 0) return resultMap;

    const code = countryCode ? this.normalizeCode(countryCode) : "";
    if (!code) {
      for (const id of productIds) {
        resultMap.set(
          id,
          this.fail(
            id,
            "COUNTRY_NOT_SELECTED",
            "Please select a country to verify availability and local pricing",
          ),
        );
      }
      return resultMap;
    }

    const country = await this.prisma.country.findUnique({ where: { code } });
    if (!country || !country.isActive) {
      for (const id of productIds) {
        resultMap.set(
          id,
          this.fail(
            id,
            "INVALID_COUNTRY",
            `Country '${code}' is not supported or is inactive`,
            { countryCode: code },
          ),
        );
      }
      return resultMap;
    }

    const products = await this.prisma.ecomProduct.findMany({
      where: { id: { in: productIds } },
      include: {
        variants: true,
        markets: { where: { countryCode: code } },
        vendor: {
          include: {
            markets: { where: { isActive: true } },
          },
        },
      },
    });

    const byId = new Map(products.map((p) => [p.id, p]));
    for (const id of productIds) {
      const product = byId.get(id);
      if (!product) {
        resultMap.set(
          id,
          this.fail(id, "PRODUCT_NOT_FOUND", `Product #${id} not found`, {
            countryCode: code,
          }),
        );
        continue;
      }
      resultMap.set(id, this.evaluateLoadedProduct(product, code, null, 1));
    }

    return resultMap;
  }

  evaluateLoadedProduct(
    product: any,
    countryCode: string,
    variantId?: number | null,
    quantity = 1,
  ): ProductMarketAvailabilityResult {
    const code = this.normalizeCode(countryCode);

    if (!product.isActive) {
      return this.fail(product.id, "PRODUCT_INACTIVE", "Product is inactive", {
        variantId,
        vendorId: product.vendorId,
        countryCode: code,
      });
    }

    if (
      product.approvalStatus &&
      product.approvalStatus !== ProductApprovalStatus.APPROVED
    ) {
      return this.fail(
        product.id,
        "PRODUCT_UNAPPROVED",
        `Product approval status is ${product.approvalStatus}`,
        { variantId, vendorId: product.vendorId, countryCode: code },
      );
    }

    const vendor = product.vendor;
    if (!vendor || !vendor.isActive) {
      return this.fail(product.id, "VENDOR_INACTIVE", "Vendor is inactive", {
        variantId,
        vendorId: product.vendorId,
        countryCode: code,
      });
    }

    if (
      vendor.approvalStatus &&
      vendor.approvalStatus !== VendorApprovalStatus.APPROVED
    ) {
      return this.fail(
        product.id,
        "VENDOR_UNAPPROVED",
        `Vendor approval status is ${vendor.approvalStatus}`,
        { variantId, vendorId: vendor.id, countryCode: code },
      );
    }

    if (vendor.markets && vendor.markets.length > 0) {
      const activeVendorMarket = vendor.markets.find(
        (m: any) => this.normalizeCode(m.countryCode) === code && m.isActive,
      );
      if (!activeVendorMarket) {
        return this.fail(
          product.id,
          "VENDOR_MARKET_INACTIVE",
          `Vendor does not actively sell in ${code}`,
          { variantId, vendorId: vendor.id, countryCode: code },
        );
      }
    }

    const market = (product.markets ?? []).find(
      (m: any) => this.normalizeCode(m.countryCode) === code,
    );
    if (!market || !market.isActive || !market.isAvailable) {
      return this.fail(
        product.id,
        "MARKET_NOT_AVAILABLE",
        `Product is not available in ${code}`,
        { variantId, vendorId: vendor.id, countryCode: code },
      );
    }

    if (
      market.approvalStatus &&
      market.approvalStatus !== ProductApprovalStatus.APPROVED
    ) {
      return this.fail(
        product.id,
        "MARKET_UNAPPROVED",
        `Product market listing in ${code} is ${market.approvalStatus}`,
        { variantId, vendorId: vendor.id, countryCode: code },
      );
    }

    if (quantity < (market.minOrderQty ?? 1)) {
      return this.fail(
        product.id,
        "MIN_ORDER_QTY_NOT_MET",
        `Minimum order quantity in ${code} is ${market.minOrderQty ?? 1}`,
        { variantId, vendorId: vendor.id, countryCode: code },
      );
    }

    if (
      market.maxOrderQty !== null &&
      market.maxOrderQty !== undefined &&
      quantity > market.maxOrderQty
    ) {
      return this.fail(
        product.id,
        "MAX_ORDER_QTY_EXCEEDED",
        `Maximum order quantity in ${code} is ${market.maxOrderQty}`,
        { variantId, vendorId: vendor.id, countryCode: code },
      );
    }

    const marketPriceDecimal =
      market.price instanceof Prisma.Decimal
        ? market.price
        : new Prisma.Decimal(market.price.toString());

    const priceMeta = {
      countryCode: code,
      marketPrice: marketPriceDecimal.toFixed(2),
      marketPriceNumber: Number(marketPriceDecimal.toFixed(2)),
      currency: market.currency,
    };

    // Existing product & variant stock check
    let availableStock = 0;
    if (variantId !== undefined && variantId !== null) {
      const variant = (product.variants ?? []).find(
        (v: any) => v.id === variantId && v.isActive,
      );
      if (!variant) {
        return this.fail(
          product.id,
          "OUT_OF_STOCK",
          `Variant #${variantId} is unavailable`,
          { variantId, vendorId: vendor.id, availableStock: 0, ...priceMeta },
        );
      }
      availableStock = product.hasVariants ? variant.stock : product.stock;
      if (availableStock < quantity) {
        return this.fail(
          product.id,
          "OUT_OF_STOCK",
          `Only ${availableStock} units available for selected variant`,
          { variantId, vendorId: vendor.id, availableStock, ...priceMeta },
        );
      }
    } else if (product.hasVariants) {
      const activeVariants = (product.variants ?? []).filter(
        (v: any) => v.isActive,
      );
      availableStock = activeVariants.reduce(
        (sum: number, v: any) => sum + (v.stock ?? 0),
        0,
      );
      const hasStock = activeVariants.some((v: any) => v.stock >= quantity);
      if (!hasStock) {
        return this.fail(
          product.id,
          "OUT_OF_STOCK",
          "All variants are out of stock",
          { vendorId: vendor.id, availableStock: 0, ...priceMeta },
        );
      }
    } else {
      availableStock = product.stock ?? 0;
      if (availableStock < quantity) {
        return this.fail(
          product.id,
          "OUT_OF_STOCK",
          `Only ${availableStock} units available in stock`,
          { vendorId: vendor.id, availableStock, ...priceMeta },
        );
      }
    }

    return {
      available: true,
      reason: "AVAILABLE",
      message: "Product is available in selected country",
      productId: product.id,
      variantId,
      vendorId: product.vendorId,
      availableStock,
      ...priceMeta,
    };
  }
}
