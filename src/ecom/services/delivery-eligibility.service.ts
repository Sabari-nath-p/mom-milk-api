import { Injectable } from "@nestjs/common";
import {
  DeliveryCoverageLevel,
  Prisma,
  ProductApprovalStatus,
  VendorApprovalStatus,
} from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";

export type DeliveryReasonCode =
  | "DELIVERABLE"
  | "DESTINATION_NOT_SELECTED"
  | "INVALID_DESTINATION"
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
  | "PRODUCT_RESTRICTED"
  | "OUT_OF_STOCK"
  | "COUNTRY_NOT_COVERED"
  | "REGION_NOT_COVERED"
  | "CITY_NOT_COVERED"
  | "POSTAL_CODE_REQUIRED"
  | "POSTAL_CODE_NOT_SUPPORTED"
  | "EXCLUDED_BY_RULE"
  | "NO_SHIPPING_METHOD";

export interface DestinationAddress {
  countryCode?: string;
  regionCode?: string;
  cityName?: string;
  postalCode?: string;
}

export interface DeliveryEligibilityInput {
  productId: number;
  variantId?: number | null;
  quantity?: number;
  destination: DestinationAddress;
  shippingMethodId?: number;
  warehouseId?: number;
  requireFullAddress?: boolean;
}

export interface DeliveryEligibilityResult {
  deliverable: boolean;
  reason: DeliveryReasonCode;
  message: string;
  productId: number;
  variantId?: number | null;
  vendorId?: number;
  warehouseId?: number | null;
  warehouseCode?: string | null;
  warehouseCountryCode?: string | null;
  availableStock?: number;
  marketPrice?: string;
  marketPriceNumber?: number;
  currency?: string;
  matchedCoverageLevel?: DeliveryCoverageLevel | null;
  availableShippingMethodIds?: number[];
  isRemoteArea?: boolean;
}

const COVERAGE_RANK: Record<DeliveryCoverageLevel, number> = {
  COUNTRY: 1,
  REGION: 2,
  CITY: 3,
  POSTAL_RANGE: 4,
  POSTAL_CODE: 5,
};

@Injectable()
export class DeliveryEligibilityService {
  constructor(private readonly prisma: PrismaService) {}

  private norm(value?: string | null): string {
    return (value ?? "").trim();
  }

  private normUpper(value?: string | null): string {
    return this.norm(value).toUpperCase();
  }

  private compactPostal(value?: string | null): string {
    return this.normUpper(value).replace(/[\s-]+/g, "");
  }

  private equalsIgnoreCase(a?: string | null, b?: string | null): boolean {
    const na = this.normUpper(a);
    const nb = this.normUpper(b);
    return na.length > 0 && na === nb;
  }

  private matchesPostalCode(rulePostal?: string | null, destPostal?: string | null): boolean {
    const a = this.compactPostal(rulePostal);
    const b = this.compactPostal(destPostal);
    return a.length > 0 && a === b;
  }

  private inPostalRange(
    destPostal?: string | null,
    startPostal?: string | null,
    endPostal?: string | null,
  ): boolean {
    const dest = this.normUpper(destPostal);
    const start = this.normUpper(startPostal);
    const end = this.normUpper(endPostal);
    if (!dest || !start || !end) return false;

    const isDigits = /^\d+$/.test(dest) && /^\d+$/.test(start) && /^\d+$/.test(end);
    if (isDigits) {
      const nDest = BigInt(dest);
      const nStart = BigInt(start);
      const nEnd = BigInt(end);
      return nDest >= nStart && nDest <= nEnd;
    }

    const cDest = this.compactPostal(dest);
    const cStart = this.compactPostal(start);
    const cEnd = this.compactPostal(end);
    return cDest >= cStart && cDest <= cEnd;
  }

  private matchesCoverageRule(
    rule: {
      countryCode: string;
      coverageLevel: DeliveryCoverageLevel;
      regionCode?: string | null;
      adminDivision?: { code: string; name: string } | null;
      cityName?: string | null;
      city?: { name: string; locality?: string | null } | null;
      postalCode?: string | null;
      postalCodeStart?: string | null;
      postalCodeEnd?: string | null;
    },
    destCountry: string,
    destRegion: string,
    destCity: string,
    destPostal: string,
  ): boolean {
    if (this.normUpper(rule.countryCode) !== destCountry) return false;

    switch (rule.coverageLevel) {
      case DeliveryCoverageLevel.COUNTRY:
        return true;

      case DeliveryCoverageLevel.REGION:
        if (!destRegion) return false;
        return (
          this.equalsIgnoreCase(rule.regionCode, destRegion) ||
          this.equalsIgnoreCase(rule.adminDivision?.code, destRegion) ||
          this.equalsIgnoreCase(rule.adminDivision?.name, destRegion)
        );

      case DeliveryCoverageLevel.CITY:
        if (!destCity) return false;
        if (
          rule.regionCode &&
          destRegion &&
          !this.equalsIgnoreCase(rule.regionCode, destRegion)
        ) {
          return false;
        }
        return (
          this.equalsIgnoreCase(rule.cityName, destCity) ||
          this.equalsIgnoreCase(rule.city?.name, destCity) ||
          this.equalsIgnoreCase(rule.city?.locality, destCity)
        );

      case DeliveryCoverageLevel.POSTAL_CODE:
        return this.matchesPostalCode(rule.postalCode, destPostal);

      case DeliveryCoverageLevel.POSTAL_RANGE:
        return this.inPostalRange(destPostal, rule.postalCodeStart, rule.postalCodeEnd);

      default:
        return false;
    }
  }

  private fail(
    productId: number,
    reason: DeliveryReasonCode,
    message: string,
    extra: Partial<DeliveryEligibilityResult> = {},
  ): DeliveryEligibilityResult {
    return {
      deliverable: false,
      reason,
      message,
      productId,
      ...extra,
    };
  }

  async checkProductEligibility(
    input: DeliveryEligibilityInput,
  ): Promise<DeliveryEligibilityResult> {
    const quantity = input.quantity ?? 1;
    const destCountry = this.normUpper(input.destination?.countryCode);

    if (!destCountry) {
      return this.fail(
        input.productId,
        "DESTINATION_NOT_SELECTED",
        "Delivery destination country has not been selected",
        { variantId: input.variantId },
      );
    }

    const country = await this.prisma.country.findUnique({
      where: { code: destCountry },
    });
    if (!country || !country.isActive) {
      return this.fail(
        input.productId,
        "INVALID_DESTINATION",
        `Destination country '${destCountry}' is unsupported or inactive`,
        { variantId: input.variantId },
      );
    }

    const destRegion = this.normUpper(input.destination?.regionCode);
    const destCity = this.norm(input.destination?.cityName);
    const destPostal = this.norm(input.destination?.postalCode);

    if (destPostal && country.postalCodeRegex) {
      const regex = new RegExp(country.postalCodeRegex, "i");
      if (!regex.test(destPostal)) {
        return this.fail(
          input.productId,
          "INVALID_DESTINATION",
          `Invalid postal code '${destPostal}' for ${country.name}`,
          { variantId: input.variantId },
        );
      }
    }

    if (input.requireFullAddress && country.requiresPostalCode && !destPostal) {
      return this.fail(
        input.productId,
        "POSTAL_CODE_REQUIRED",
        `Postal code is required for ${country.name}`,
        { variantId: input.variantId },
      );
    }

    const product = await this.prisma.ecomProduct.findUnique({
      where: { id: input.productId },
      include: {
        shippingProfile: true,
        variants: true,
        markets: { where: { countryCode: destCountry } },
        restrictions: { where: { countryCode: destCountry, isActive: true } },
        inventories: {
          where: { isActive: true },
          include: { warehouse: true },
        },
        vendor: {
          include: {
            markets: { where: { isActive: true } },
            deliveryZones: {
              where: { countryCode: destCountry, isActive: true },
              include: { adminDivision: true, city: true },
            },
            deliveryExclusions: {
              where: { countryCode: destCountry, isActive: true },
              include: { adminDivision: true, city: true },
            },
            shippingMethods: {
              where: { isActive: true },
              include: {
                rateRules: { where: { isActive: true } },
              },
            },
          },
        },
      },
    });

    if (!product) {
      return this.fail(
        input.productId,
        "PRODUCT_NOT_FOUND",
        `Product #${input.productId} not found`,
        { variantId: input.variantId },
      );
    }

    const isRemoteArea = await this.detectRemoteArea(
      destCountry,
      destCity,
      destPostal,
    );

    return this.evaluateLoadedProduct(product, {
      country,
      destCountry,
      destRegion,
      destCity,
      destPostal,
      variantId: input.variantId,
      quantity,
      shippingMethodId: input.shippingMethodId,
      warehouseId: input.warehouseId,
      isRemoteArea,
    });
  }

  async checkProductsEligibilityBatch(
    productIds: number[],
    destination: DestinationAddress,
  ): Promise<Map<number, DeliveryEligibilityResult>> {
    const resultMap = new Map<number, DeliveryEligibilityResult>();
    if (productIds.length === 0) return resultMap;

    const destCountry = this.normUpper(destination?.countryCode);
    if (!destCountry) {
      for (const productId of productIds) {
        resultMap.set(
          productId,
          this.fail(
            productId,
            "DESTINATION_NOT_SELECTED",
            "Delivery destination country has not been selected",
          ),
        );
      }
      return resultMap;
    }

    const country = await this.prisma.country.findUnique({
      where: { code: destCountry },
    });
    if (!country || !country.isActive) {
      for (const productId of productIds) {
        resultMap.set(
          productId,
          this.fail(
            productId,
            "INVALID_DESTINATION",
            `Destination country '${destCountry}' is unsupported or inactive`,
          ),
        );
      }
      return resultMap;
    }

    const destRegion = this.normUpper(destination?.regionCode);
    const destCity = this.norm(destination?.cityName);
    const destPostal = this.norm(destination?.postalCode);

    if (destPostal && country.postalCodeRegex) {
      const regex = new RegExp(country.postalCodeRegex, "i");
      if (!regex.test(destPostal)) {
        for (const productId of productIds) {
          resultMap.set(
            productId,
            this.fail(
              productId,
              "INVALID_DESTINATION",
              `Invalid postal code '${destPostal}' for ${country.name}`,
            ),
          );
        }
        return resultMap;
      }
    }

    const [products, isRemoteArea] = await Promise.all([
      this.prisma.ecomProduct.findMany({
        where: { id: { in: productIds } },
        include: {
          shippingProfile: true,
          variants: true,
          markets: { where: { countryCode: destCountry } },
          restrictions: { where: { countryCode: destCountry, isActive: true } },
          inventories: {
            where: { isActive: true },
            include: { warehouse: true },
          },
          vendor: {
            include: {
              markets: { where: { isActive: true } },
              deliveryZones: {
                where: { countryCode: destCountry, isActive: true },
                include: { adminDivision: true, city: true },
              },
              deliveryExclusions: {
                where: { countryCode: destCountry, isActive: true },
                include: { adminDivision: true, city: true },
              },
              shippingMethods: {
                where: { isActive: true },
                include: {
                  rateRules: { where: { isActive: true } },
                },
              },
            },
          },
        },
      }),
      this.detectRemoteArea(destCountry, destCity, destPostal),
    ]);

    const byId = new Map(products.map((p) => [p.id, p]));
    for (const productId of productIds) {
      const product = byId.get(productId);
      if (!product) {
        resultMap.set(
          productId,
          this.fail(
            productId,
            "PRODUCT_NOT_FOUND",
            `Product #${productId} not found`,
          ),
        );
        continue;
      }

      resultMap.set(
        productId,
        this.evaluateLoadedProduct(product, {
          country,
          destCountry,
          destRegion,
          destCity,
          destPostal,
          quantity: 1,
          isRemoteArea,
        }),
      );
    }

    return resultMap;
  }

  private async detectRemoteArea(
    destCountry: string,
    destCity: string,
    destPostal: string,
  ): Promise<boolean> {
    if (destPostal) {
      const zip = await this.prisma.zipCode.findFirst({
        where: {
          OR: [
            { countryCode: destCountry, zipcode: destPostal },
            { country: destCountry, zipcode: destPostal },
          ],
          isRemoteArea: true,
        },
        select: { id: true },
      });
      if (zip) return true;
    }

    if (destCity) {
      const city = await this.prisma.city.findFirst({
        where: {
          countryCode: destCountry,
          name: destCity,
          isRemoteArea: true,
        },
        select: { id: true },
      });
      if (city) return true;
    }

    return false;
  }

  evaluateLoadedProduct(
    product: any,
    ctx: {
      country: { code: string; name: string; requiresPostalCode: boolean };
      destCountry: string;
      destRegion: string;
      destCity: string;
      destPostal: string;
      variantId?: number | null;
      quantity: number;
      shippingMethodId?: number;
      warehouseId?: number;
      isRemoteArea: boolean;
    },
  ): DeliveryEligibilityResult {
    const {
      country,
      destCountry,
      destRegion,
      destCity,
      destPostal,
      variantId,
      quantity,
      shippingMethodId,
      warehouseId,
      isRemoteArea,
    } = ctx;

    // 1. Product active & approved
    if (!product.isActive) {
      return this.fail(product.id, "PRODUCT_INACTIVE", "Product is inactive", {
        variantId,
        vendorId: product.vendorId,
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
        { variantId, vendorId: product.vendorId },
      );
    }

    // 2. Vendor active & approved & operates in target market
    const vendor = product.vendor;
    if (!vendor || !vendor.isActive) {
      return this.fail(product.id, "VENDOR_INACTIVE", "Vendor is inactive", {
        variantId,
        vendorId: product.vendorId,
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
        { variantId, vendorId: vendor.id },
      );
    }

    if (vendor.markets && vendor.markets.length > 0) {
      const activeVendorMarket = vendor.markets.find(
        (m: any) =>
          this.normUpper(m.countryCode) === destCountry && m.isActive,
      );
      if (!activeVendorMarket) {
        return this.fail(
          product.id,
          "VENDOR_MARKET_INACTIVE",
          `Vendor is not actively selling in ${destCountry}`,
          { variantId, vendorId: vendor.id },
        );
      }
    }

    // 3. Product enabled in customer's market
    const market = (product.markets ?? []).find(
      (m: any) => this.normUpper(m.countryCode) === destCountry,
    );
    if (!market || !market.isActive || !market.isAvailable) {
      return this.fail(
        product.id,
        "MARKET_NOT_AVAILABLE",
        `Product is not available in ${destCountry}`,
        { variantId, vendorId: vendor.id },
      );
    }
    if (
      market.approvalStatus &&
      market.approvalStatus !== ProductApprovalStatus.APPROVED
    ) {
      return this.fail(
        product.id,
        "MARKET_UNAPPROVED",
        `Product market listing is ${market.approvalStatus} for ${destCountry}`,
        { variantId, vendorId: vendor.id },
      );
    }
    if (quantity < (market.minOrderQty ?? 1)) {
      return this.fail(
        product.id,
        "MIN_ORDER_QTY_NOT_MET",
        `Minimum order quantity for ${destCountry} is ${market.minOrderQty ?? 1}`,
        { variantId, vendorId: vendor.id },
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
        `Maximum order quantity for ${destCountry} is ${market.maxOrderQty}`,
        { variantId, vendorId: vendor.id },
      );
    }

    const marketPriceDecimal =
      market.price instanceof Prisma.Decimal
        ? market.price
        : new Prisma.Decimal(market.price);

    const priceMeta = {
      marketPrice: marketPriceDecimal.toFixed(2),
      marketPriceNumber: Number(marketPriceDecimal.toFixed(2)),
      currency: market.currency,
    };

    // 4. Legal / operational product restrictions
    const matchedRestriction = (product.restrictions ?? []).find((r: any) => {
      if (!r.isActive || this.normUpper(r.countryCode) !== destCountry) {
        return false;
      }
      if (r.regionCode && !this.equalsIgnoreCase(r.regionCode, destRegion)) {
        return false;
      }
      if (r.cityName && !this.equalsIgnoreCase(r.cityName, destCity)) {
        return false;
      }
      if (r.postalCode && !this.matchesPostalCode(r.postalCode, destPostal)) {
        return false;
      }
      return true;
    });
    if (matchedRestriction) {
      return this.fail(
        product.id,
        "PRODUCT_RESTRICTED",
        matchedRestriction.reason ||
          `Product is restricted (${matchedRestriction.restrictionType}) in this destination`,
        { variantId, vendorId: vendor.id, ...priceMeta },
      );
    }

    // 5. Warehouse inventory availability
    const activeInventories = (product.inventories ?? []).filter(
      (inv: any) => inv.isActive && (!inv.warehouse || inv.warehouse.isActive),
    );
    const filteredInventories = warehouseId
      ? activeInventories.filter((inv: any) => inv.warehouseId === warehouseId)
      : activeInventories;

    let selectedWarehouseId: number | null = null;
    let selectedWarehouseCode: string | null = null;
    let selectedWarehouseCountry: string | null = null;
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
          { variantId, vendorId: vendor.id, ...priceMeta },
        );
      }

      const variantInvs = filteredInventories.filter(
        (inv: any) => inv.variantId === variantId,
      );
      if (variantInvs.length > 0) {
        const eligibleInvs = variantInvs
          .map((inv: any) => ({
            inv,
            available: Math.max(0, inv.quantity - inv.reservedQuantity),
          }))
          .filter((x: any) => x.available >= quantity)
          .sort((a: any, b: any) =>
            this.compareWarehousePreference(a, b, destCountry),
          );

        if (eligibleInvs.length === 0) {
          return this.fail(
            product.id,
            "OUT_OF_STOCK",
            "Insufficient warehouse inventory for selected variant",
            { variantId, vendorId: vendor.id, availableStock: 0, ...priceMeta },
          );
        }

        const chosen = eligibleInvs[0];
        selectedWarehouseId = chosen.inv.warehouseId;
        selectedWarehouseCode = chosen.inv.warehouse?.code ?? null;
        selectedWarehouseCountry = chosen.inv.warehouse?.countryCode ?? null;
        availableStock = eligibleInvs.reduce(
          (sum: number, x: any) => sum + x.available,
          0,
        );
      } else {
        if (variant.stock < quantity) {
          return this.fail(
            product.id,
            "OUT_OF_STOCK",
            "Variant is out of stock",
            {
              variantId,
              vendorId: vendor.id,
              availableStock: variant.stock,
              ...priceMeta,
            },
          );
        }
        availableStock = variant.stock;
      }
    } else if (product.hasVariants) {
      const activeVariantIds = new Set(
        (product.variants ?? [])
          .filter((v: any) => v.isActive)
          .map((v: any) => v.id),
      );
      const variantInvs = filteredInventories.filter(
        (inv: any) =>
          inv.variantId !== null && activeVariantIds.has(inv.variantId),
      );

      if (variantInvs.length > 0) {
        const eligibleInvs = variantInvs
          .map((inv: any) => ({
            inv,
            available: Math.max(0, inv.quantity - inv.reservedQuantity),
          }))
          .filter((x: any) => x.available >= quantity)
          .sort((a: any, b: any) =>
            this.compareWarehousePreference(a, b, destCountry),
          );

        if (eligibleInvs.length === 0) {
          return this.fail(
            product.id,
            "OUT_OF_STOCK",
            "No variant has sufficient inventory across warehouses",
            { vendorId: vendor.id, availableStock: 0, ...priceMeta },
          );
        }
        selectedWarehouseId = eligibleInvs[0].inv.warehouseId;
        selectedWarehouseCode = eligibleInvs[0].inv.warehouse?.code ?? null;
        selectedWarehouseCountry =
          eligibleInvs[0].inv.warehouse?.countryCode ?? null;
        availableStock = eligibleInvs.reduce(
          (sum: number, x: any) => sum + x.available,
          0,
        );
      } else {
        const inStockVariants = (product.variants ?? []).filter(
          (v: any) => v.isActive && v.stock >= quantity,
        );
        if (inStockVariants.length === 0) {
          return this.fail(
            product.id,
            "OUT_OF_STOCK",
            "All product variants are out of stock",
            { vendorId: vendor.id, availableStock: 0, ...priceMeta },
          );
        }
        availableStock = inStockVariants.reduce(
          (sum: number, v: any) => sum + v.stock,
          0,
        );
      }
    } else {
      const productInvs = filteredInventories.filter(
        (inv: any) => inv.variantId === null,
      );
      if (productInvs.length > 0) {
        const eligibleInvs = productInvs
          .map((inv: any) => ({
            inv,
            available: Math.max(0, inv.quantity - inv.reservedQuantity),
          }))
          .filter((x: any) => x.available >= quantity)
          .sort((a: any, b: any) =>
            this.compareWarehousePreference(a, b, destCountry),
          );

        if (eligibleInvs.length === 0) {
          return this.fail(
            product.id,
            "OUT_OF_STOCK",
            "Product is out of stock across all warehouses",
            { vendorId: vendor.id, availableStock: 0, ...priceMeta },
          );
        }
        selectedWarehouseId = eligibleInvs[0].inv.warehouseId;
        selectedWarehouseCode = eligibleInvs[0].inv.warehouse?.code ?? null;
        selectedWarehouseCountry =
          eligibleInvs[0].inv.warehouse?.countryCode ?? null;
        availableStock = eligibleInvs.reduce(
          (sum: number, x: any) => sum + x.available,
          0,
        );
      } else {
        if (product.stock < quantity) {
          return this.fail(product.id, "OUT_OF_STOCK", "Product is out of stock", {
            vendorId: vendor.id,
            availableStock: product.stock,
            ...priceMeta,
          });
        }
        availableStock = product.stock;
      }
    }

    // 6 & 7. Geographic Exclusions & Delivery Zone Coverage (specific exclusion beats broader coverage)
    const zonesForCountry = (vendor.deliveryZones ?? []).filter(
      (z: any) => z.isActive && this.normUpper(z.countryCode) === destCountry,
    );
    const exclusionsForCountry = (vendor.deliveryExclusions ?? []).filter(
      (e: any) => e.isActive && this.normUpper(e.countryCode) === destCountry,
    );

    const matchingZones = zonesForCountry.filter((z: any) =>
      this.matchesCoverageRule(z, destCountry, destRegion, destCity, destPostal),
    );
    const matchingExclusions = exclusionsForCountry.filter((e: any) =>
      this.matchesCoverageRule(e, destCountry, destRegion, destCity, destPostal),
    );

    const maxZoneRank = matchingZones.reduce(
      (max: number, z: any) =>
        Math.max(max, COVERAGE_RANK[z.coverageLevel as DeliveryCoverageLevel] ?? 0),
      0,
    );
    const maxExclusionRank = matchingExclusions.reduce(
      (max: number, e: any) =>
        Math.max(max, COVERAGE_RANK[e.coverageLevel as DeliveryCoverageLevel] ?? 0),
      0,
    );

    if (matchingExclusions.length > 0 && maxExclusionRank >= maxZoneRank) {
      const sortedExcl = [...matchingExclusions].sort(
        (a: any, b: any) =>
          (COVERAGE_RANK[b.coverageLevel as DeliveryCoverageLevel] ?? 0) -
          (COVERAGE_RANK[a.coverageLevel as DeliveryCoverageLevel] ?? 0),
      );
      return this.fail(
        product.id,
        "EXCLUDED_BY_RULE",
        sortedExcl[0]?.reason || "Destination is excluded by vendor delivery rules",
        { variantId, vendorId: vendor.id, availableStock, ...priceMeta },
      );
    }

    if (matchingZones.length === 0) {
      if (zonesForCountry.length === 0) {
        return this.fail(
          product.id,
          "COUNTRY_NOT_COVERED",
          `Vendor does not deliver to ${destCountry}`,
          { variantId, vendorId: vendor.id, availableStock, ...priceMeta },
        );
      }

      const hasPostalZones = zonesForCountry.some(
        (z: any) =>
          z.coverageLevel === DeliveryCoverageLevel.POSTAL_CODE ||
          z.coverageLevel === DeliveryCoverageLevel.POSTAL_RANGE,
      );
      if (hasPostalZones) {
        if (country.requiresPostalCode && !destPostal) {
          return this.fail(
            product.id,
            "POSTAL_CODE_REQUIRED",
            `Postal code is required to verify delivery coverage in ${country.name}`,
            { variantId, vendorId: vendor.id, availableStock, ...priceMeta },
          );
        }
        return this.fail(
          product.id,
          "POSTAL_CODE_NOT_SUPPORTED",
          `Vendor does not deliver to postal code '${destPostal || "unspecified"}'`,
          { variantId, vendorId: vendor.id, availableStock, ...priceMeta },
        );
      }

      const hasCityZones = zonesForCountry.some(
        (z: any) => z.coverageLevel === DeliveryCoverageLevel.CITY,
      );
      if (hasCityZones) {
        return this.fail(
          product.id,
          "CITY_NOT_COVERED",
          `Vendor does not deliver to city '${destCity || "unspecified"}'`,
          { variantId, vendorId: vendor.id, availableStock, ...priceMeta },
        );
      }

      const hasRegionZones = zonesForCountry.some(
        (z: any) => z.coverageLevel === DeliveryCoverageLevel.REGION,
      );
      if (hasRegionZones) {
        return this.fail(
          product.id,
          "REGION_NOT_COVERED",
          `Vendor does not deliver to region '${destRegion || "unspecified"}' in ${destCountry}`,
          { variantId, vendorId: vendor.id, availableStock, ...priceMeta },
        );
      }

      return this.fail(
        product.id,
        "COUNTRY_NOT_COVERED",
        `Vendor does not cover ${destCountry}`,
        { variantId, vendorId: vendor.id, availableStock, ...priceMeta },
      );
    }

    const bestMatchedZone = [...matchingZones].sort(
      (a: any, b: any) =>
        (COVERAGE_RANK[b.coverageLevel as DeliveryCoverageLevel] ?? 0) -
          (COVERAGE_RANK[a.coverageLevel as DeliveryCoverageLevel] ?? 0) ||
        (b.priority ?? 0) - (a.priority ?? 0),
    )[0];

    // 8. At least one valid shipping method exists
    const unitWeightKg = Number(
      product.weightKg ?? product.shippingProfile?.defaultWeightKg ?? 0,
    );
    const totalWeightKg = unitWeightKg * quantity;

    const validMethods = (vendor.shippingMethods ?? []).filter((sm: any) => {
      if (!sm.isActive) return false;
      if (shippingMethodId && sm.id !== shippingMethodId) return false;
      if (
        sm.warehouseId !== null &&
        sm.warehouseId !== undefined &&
        selectedWarehouseId !== null &&
        sm.warehouseId !== selectedWarehouseId
      ) {
        return false;
      }
      if (
        sm.shippingProfileId !== null &&
        sm.shippingProfileId !== undefined &&
        sm.shippingProfileId !== product.shippingProfileId
      ) {
        return false;
      }
      if (
        sm.destinationCountryCode &&
        this.normUpper(sm.destinationCountryCode) !== destCountry
      ) {
        return false;
      }
      if (
        sm.originCountryCode &&
        selectedWarehouseCountry &&
        this.normUpper(sm.originCountryCode) !==
          this.normUpper(selectedWarehouseCountry)
      ) {
        return false;
      }

      const rules = (sm.rateRules ?? []).filter((rule: any) => {
        if (!rule.isActive) return false;
        if (rule.countryCode && this.normUpper(rule.countryCode) !== destCountry) {
          return false;
        }
        if (
          rule.regionCode &&
          (!destRegion || !this.equalsIgnoreCase(rule.regionCode, destRegion))
        ) {
          return false;
        }
        if (
          rule.maxWeightKg !== null &&
          rule.maxWeightKg !== undefined &&
          totalWeightKg > Number(rule.maxWeightKg)
        ) {
          return false;
        }
        return true;
      });

      return rules.length > 0;
    });

    if (validMethods.length === 0) {
      return this.fail(
        product.id,
        "NO_SHIPPING_METHOD",
        `No valid shipping method available to ${destCountry}`,
        {
          variantId,
          vendorId: vendor.id,
          warehouseId: selectedWarehouseId,
          warehouseCode: selectedWarehouseCode,
          warehouseCountryCode: selectedWarehouseCountry,
          availableStock,
          matchedCoverageLevel: bestMatchedZone.coverageLevel,
          isRemoteArea,
          ...priceMeta,
        },
      );
    }

    return {
      deliverable: true,
      reason: "DELIVERABLE",
      message: "Deliverable to destination",
      productId: product.id,
      variantId,
      vendorId: vendor.id,
      warehouseId: selectedWarehouseId,
      warehouseCode: selectedWarehouseCode,
      warehouseCountryCode: selectedWarehouseCountry,
      availableStock,
      matchedCoverageLevel: bestMatchedZone.coverageLevel,
      availableShippingMethodIds: validMethods.map((m: any) => m.id),
      isRemoteArea,
      ...priceMeta,
    };
  }

  private compareWarehousePreference(
    a: { inv: any; available: number },
    b: { inv: any; available: number },
    destCountry: string,
  ): number {
    const aSameCountry =
      this.normUpper(a.inv.warehouse?.countryCode) === destCountry ? 1 : 0;
    const bSameCountry =
      this.normUpper(b.inv.warehouse?.countryCode) === destCountry ? 1 : 0;
    if (aSameCountry !== bSameCountry) return bSameCountry - aSameCountry;

    const aDefault = a.inv.warehouse?.isDefault ? 1 : 0;
    const bDefault = b.inv.warehouse?.isDefault ? 1 : 0;
    if (aDefault !== bDefault) return bDefault - aDefault;

    return b.available - a.available;
  }
}
