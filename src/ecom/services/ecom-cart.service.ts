import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { AddToCartDto, UpdateCartItemDto } from "../dto/cart.dto";
import { CalculateShippingQuoteDto, SetCartDestinationDto } from "../dto/shipping.dto";
import { EcomAnalyticsTrackerService } from "./ecom-analytics-tracker.service";
import {
  DeliveryEligibilityResult,
  DeliveryEligibilityService,
  DestinationAddress,
} from "./delivery-eligibility.service";
import {
  ShippingCalcItemInput,
  ShippingCalculationService,
} from "./shipping-calculation.service";

@Injectable()
export class EcomCartService {
  constructor(
    private prisma: PrismaService,
    @Optional() private analyticsTracker?: EcomAnalyticsTrackerService,
    @Optional() private deliveryEligibilityService?: DeliveryEligibilityService,
    @Optional() private shippingCalculationService?: ShippingCalculationService,
  ) {}

  private async getOrCreateCart(userId: number) {
    let cart = await this.prisma.ecomCart.findUnique({
      where: { userId },
    });
    if (!cart) {
      cart = await this.prisma.ecomCart.create({ data: { userId } });
    }
    return cart;
  }

  async getCart(userId: number) {
    const cart = await this.prisma.ecomCart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: {
              include: {
                images: { where: { isPrimary: true }, take: 1 },
                vendor: { select: { id: true, storeName: true } },
              },
            },
            variant: {
              include: {
                images: { orderBy: { sortOrder: "asc" } },
              },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!cart) return { items: [], total: 0 };

    const total = cart.items.reduce((sum, item) => {
      const price = item.variant ? item.variant.price : item.product.basePrice;
      return sum + price * item.quantity;
    }, 0);

    return { ...cart, total };
  }

  async addItem(userId: number, dto: AddToCartDto) {
    const cart = await this.getOrCreateCart(userId);

    // Validate product
    const product = await this.prisma.ecomProduct.findFirst({
      where: { id: dto.productId, isActive: true },
    });
    if (!product) throw new NotFoundException("Product not found or inactive");

    // Validate variant if product has variants
    if (product.hasVariants && !dto.variantId) {
      throw new BadRequestException(
        "This product requires a variant selection",
      );
    }

    if (dto.variantId) {
      const variant = await this.prisma.ecomProductVariant.findFirst({
        where: { id: dto.variantId, productId: dto.productId, isActive: true },
      });
      if (!variant)
        throw new NotFoundException("Variant not found or inactive");

      const available = product.hasVariants ? variant.stock : product.stock;
      if (available < dto.quantity) {
        throw new BadRequestException(
          `Only ${available} units available in stock`,
        );
      }
    } else {
      if (product.stock < dto.quantity) {
        throw new BadRequestException(
          `Only ${product.stock} units available in stock`,
        );
      }
    }

    // Upsert cart item
    const existingItem = await this.prisma.ecomCartItem.findFirst({
      where: {
        cartId: cart.id,
        productId: dto.productId,
        variantId: dto.variantId ?? null,
      },
    });

    if (existingItem) {
      const updated = await this.prisma.ecomCartItem.update({
        where: { id: existingItem.id },
        data: { quantity: existingItem.quantity + dto.quantity },
      });
      this.analyticsTracker
        ?.recordAddToCart(product.id, product.vendorId)
        .catch(() => undefined);
      return updated;
    }

    const created = await this.prisma.ecomCartItem.create({
      data: {
        cartId: cart.id,
        productId: dto.productId,
        variantId: dto.variantId ?? null,
        quantity: dto.quantity,
      },
    });
    this.analyticsTracker
      ?.recordAddToCart(product.id, product.vendorId)
      .catch(() => undefined);
    return created;
  }

  async updateItem(userId: number, itemId: number, dto: UpdateCartItemDto) {
    const cart = await this.prisma.ecomCart.findUnique({ where: { userId } });
    if (!cart) throw new NotFoundException("Cart not found");

    const item = await this.prisma.ecomCartItem.findFirst({
      where: { id: itemId, cartId: cart.id },
    });
    if (!item) throw new NotFoundException("Cart item not found");

    if (dto.quantity === 0) {
      return this.prisma.ecomCartItem.delete({ where: { id: itemId } });
    }

    return this.prisma.ecomCartItem.update({
      where: { id: itemId },
      data: { quantity: dto.quantity },
    });
  }

  async removeItem(userId: number, itemId: number) {
    const cart = await this.prisma.ecomCart.findUnique({ where: { userId } });
    if (!cart) throw new NotFoundException("Cart not found");

    const item = await this.prisma.ecomCartItem.findFirst({
      where: { id: itemId, cartId: cart.id },
    });
    if (!item) throw new NotFoundException("Cart item not found");

    return this.prisma.ecomCartItem.delete({ where: { id: itemId } });
  }

  async clearCart(userId: number) {
    const cart = await this.prisma.ecomCart.findUnique({ where: { userId } });
    if (!cart) return { deleted: 0 };

    const result = await this.prisma.ecomCartItem.deleteMany({
      where: { cartId: cart.id },
    });
    return { deleted: result.count };
  }

  async getCartItems(userId: number) {
    const cart = await this.prisma.ecomCart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: true,
            variant: true,
          },
        },
      },
    });
    return cart?.items ?? [];
  }

  async setDestination(userId: number, dto: SetCartDestinationDto) {
    const countryCode = dto.countryCode.trim().toUpperCase();
    const country = await this.prisma.country.findUnique({
      where: { code: countryCode },
    });
    if (!country || !country.isActive) {
      throw new BadRequestException(
        `Country '${countryCode}' is unsupported or inactive`,
      );
    }

    const postalCode = dto.postalCode?.trim() || null;
    if (country.requiresPostalCode && !postalCode) {
      throw new BadRequestException(
        `Postal code is required for ${country.name}`,
      );
    }
    if (postalCode && country.postalCodeRegex) {
      const regex = new RegExp(country.postalCodeRegex, "i");
      if (!regex.test(postalCode)) {
        throw new BadRequestException(
          `Invalid postal code '${postalCode}' for ${country.name}`,
        );
      }
    }

    const cart = await this.getOrCreateCart(userId);
    const updated = await this.prisma.ecomCart.update({
      where: { id: cart.id },
      data: {
        countryCode: country.code,
        regionCode: dto.regionCode?.trim() || null,
        cityName: dto.cityName?.trim() || null,
        postalCode,
      },
    });

    const validation = await this.validateCart(userId, {
      countryCode: updated.countryCode ?? undefined,
      regionCode: updated.regionCode ?? undefined,
      cityName: updated.cityName ?? undefined,
      postalCode: updated.postalCode ?? undefined,
    });

    return {
      cartId: updated.id,
      destination: {
        countryCode: updated.countryCode,
        regionCode: updated.regionCode,
        cityName: updated.cityName,
        postalCode: updated.postalCode,
      },
      ...validation,
    };
  }

  async validateCart(
    userId: number,
    overrideDestination?: DestinationAddress,
  ) {
    const cart = await this.prisma.ecomCart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: {
              include: {
                vendor: { select: { id: true, storeName: true } },
                shippingProfile: true,
              },
            },
            variant: true,
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    const destination: DestinationAddress = {
      countryCode:
        overrideDestination?.countryCode ?? cart?.countryCode ?? undefined,
      regionCode: overrideDestination?.regionCode ?? cart?.regionCode ?? undefined,
      cityName: overrideDestination?.cityName ?? cart?.cityName ?? undefined,
      postalCode: overrideDestination?.postalCode ?? cart?.postalCode ?? undefined,
    };

    if (!cart || cart.items.length === 0) {
      return {
        valid: false,
        reason: "EMPTY_CART",
        destinationSelected: Boolean(destination.countryCode),
        destination,
        items: [],
        invalidItems: [],
      };
    }

    if (!destination.countryCode) {
      return {
        valid: false,
        reason: "DESTINATION_NOT_SELECTED",
        destinationSelected: false,
        destination,
        items: cart.items.map((item) => ({
          cartItemId: item.id,
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity,
          deliverable: false,
          reason: "DESTINATION_NOT_SELECTED",
        })),
        invalidItems: cart.items.map((item) => ({
          cartItemId: item.id,
          productId: item.productId,
          reason: "DESTINATION_NOT_SELECTED",
        })),
      };
    }

    if (!this.deliveryEligibilityService) {
      throw new BadRequestException("Delivery eligibility service is unavailable");
    }

    const itemResults: Array<{
      cartItem: any;
      eligibility: DeliveryEligibilityResult;
    }> = [];

    for (const item of cart.items) {
      const eligibility =
        await this.deliveryEligibilityService.checkProductEligibility({
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity,
          destination,
          requireFullAddress: true,
        });
      itemResults.push({ cartItem: item, eligibility });
    }

    const invalidItems = itemResults
      .filter((r) => !r.eligibility.deliverable)
      .map((r) => ({
        cartItemId: r.cartItem.id,
        productId: r.cartItem.productId,
        productName: r.cartItem.product.name,
        variantId: r.cartItem.variantId,
        quantity: r.cartItem.quantity,
        reason: r.eligibility.reason,
        message: r.eligibility.message,
      }));

    return {
      valid: invalidItems.length === 0,
      destinationSelected: true,
      destination,
      items: itemResults.map((r) => ({
        cartItemId: r.cartItem.id,
        productId: r.cartItem.productId,
        productName: r.cartItem.product.name,
        vendorId: r.cartItem.product.vendorId,
        vendorName: r.cartItem.product.vendor?.storeName,
        variantId: r.cartItem.variantId,
        quantity: r.cartItem.quantity,
        ...r.eligibility,
      })),
      invalidItems,
    };
  }

  async calculateShippingOptions(
    userId: number,
    dto?: CalculateShippingQuoteDto,
  ) {
    if (!this.deliveryEligibilityService || !this.shippingCalculationService) {
      throw new BadRequestException(
        "Shipping calculation service is unavailable",
      );
    }

    const cart = await this.prisma.ecomCart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: {
              include: {
                shippingProfile: true,
                vendor: { select: { id: true, storeName: true } },
              },
            },
            variant: true,
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    const destination: DestinationAddress = {
      countryCode: dto?.countryCode ?? cart?.countryCode ?? undefined,
      regionCode: dto?.regionCode ?? cart?.regionCode ?? undefined,
      cityName: dto?.cityName ?? cart?.cityName ?? undefined,
      postalCode: dto?.postalCode ?? cart?.postalCode ?? undefined,
    };

    if (!destination.countryCode) {
      throw new BadRequestException(
        "Destination countryCode is required to calculate shipping",
      );
    }

    // Use explicit preview items or persisted cart items
    let lineEntries: Array<{
      productId: number;
      variantId: number | null;
      quantity: number;
      product: any;
      variant: any;
    }> = [];

    if (dto?.items && dto.items.length > 0) {
      const productIds = [...new Set(dto.items.map((i) => i.productId))];
      const products = await this.prisma.ecomProduct.findMany({
        where: { id: { in: productIds } },
        include: {
          shippingProfile: true,
          vendor: { select: { id: true, storeName: true } },
          variants: true,
        },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));
      for (const reqItem of dto.items) {
        const product = productMap.get(reqItem.productId);
        if (!product) {
          throw new NotFoundException(`Product #${reqItem.productId} not found`);
        }
        const variant = reqItem.variantId
          ? (product.variants ?? []).find((v) => v.id === reqItem.variantId) ??
            null
          : null;
        lineEntries.push({
          productId: product.id,
          variantId: variant?.id ?? null,
          quantity: reqItem.quantity,
          product,
          variant,
        });
      }
    } else if (cart && cart.items.length > 0) {
      lineEntries = cart.items.map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
        quantity: item.quantity,
        product: item.product,
        variant: item.variant,
      }));
    } else {
      throw new BadRequestException("No items provided and cart is empty");
    }

    const groups = new Map<
      string,
      {
        vendorId: number;
        vendorName: string;
        warehouseId: number | null;
        isRemoteArea: boolean;
        currency: string;
        itemsSubtotal: Prisma.Decimal;
        calcItems: ShippingCalcItemInput[];
        lineDetails: any[];
      }
    >();
    const invalidItems: any[] = [];

    for (const entry of lineEntries) {
      const elig = await this.deliveryEligibilityService.checkProductEligibility({
        productId: entry.productId,
        variantId: entry.variantId,
        quantity: entry.quantity,
        destination,
        requireFullAddress: true,
      });

      if (!elig.deliverable) {
        invalidItems.push({
          productId: entry.productId,
          productName: entry.product.name,
          variantId: entry.variantId,
          quantity: entry.quantity,
          reason: elig.reason,
          message: elig.message,
        });
        continue;
      }

      const unitPriceDecimal = new Prisma.Decimal(
        elig.marketPrice ??
          (entry.variant ? entry.variant.price : entry.product.basePrice),
      );
      const currency = elig.currency || "USD";
      const key = `${elig.vendorId}:${elig.warehouseId ?? 0}`;

      if (!groups.has(key)) {
        groups.set(key, {
          vendorId: elig.vendorId!,
          vendorName: entry.product.vendor?.storeName ?? `Vendor #${elig.vendorId}`,
          warehouseId: elig.warehouseId ?? null,
          isRemoteArea: Boolean(elig.isRemoteArea),
          currency,
          itemsSubtotal: new Prisma.Decimal(0),
          calcItems: [],
          lineDetails: [],
        });
      }

      const grp = groups.get(key)!;
      grp.itemsSubtotal = grp.itemsSubtotal.plus(
        unitPriceDecimal.mul(entry.quantity),
      );
      grp.calcItems.push({
        product: entry.product,
        variant: entry.variant,
        quantity: entry.quantity,
        unitPriceDecimal,
        currency,
      });
      grp.lineDetails.push({
        productId: entry.productId,
        productName: entry.product.name,
        variantId: entry.variantId,
        quantity: entry.quantity,
        unitPrice: unitPriceDecimal.toFixed(2),
        lineTotal: unitPriceDecimal.mul(entry.quantity).toFixed(2),
        currency,
        warehouseId: elig.warehouseId,
      });
    }

    const vendorGroups = [];
    let totalItemsSubtotal = new Prisma.Decimal(0);
    let totalShipping = new Prisma.Decimal(0);
    let totalCustomsDuty = new Prisma.Decimal(0);

    for (const grp of groups.values()) {
      const options = await this.shippingCalculationService.calculateShippingOptions(
        {
          vendorId: grp.vendorId,
          warehouseId: grp.warehouseId,
          destination,
          items: grp.calcItems,
          isRemoteArea: grp.isRemoteArea,
        },
      );

      const recommended = options[0] ?? null;
      totalItemsSubtotal = totalItemsSubtotal.plus(grp.itemsSubtotal);
      if (recommended) {
        totalShipping = totalShipping.plus(recommended.shippingAmount);
        totalCustomsDuty = totalCustomsDuty.plus(recommended.customsDutyAmount);
      }

      vendorGroups.push({
        vendorId: grp.vendorId,
        vendorName: grp.vendorName,
        warehouseId: grp.warehouseId,
        currency: grp.currency,
        itemsSubtotal: grp.itemsSubtotal.toFixed(2),
        items: grp.lineDetails,
        shippingOptions: options,
        recommendedShippingOption: recommended,
      });
    }

    const grandTotal = totalItemsSubtotal
      .plus(totalShipping)
      .plus(totalCustomsDuty)
      .toDecimalPlaces(2);

    return {
      valid: invalidItems.length === 0 && vendorGroups.length > 0,
      destination,
      invalidItems,
      vendorGroups,
      summary: {
        itemsSubtotal: totalItemsSubtotal.toDecimalPlaces(2).toFixed(2),
        shippingTotal: totalShipping.toDecimalPlaces(2).toFixed(2),
        customsDutyTotal: totalCustomsDuty.toDecimalPlaces(2).toFixed(2),
        grandTotal: grandTotal.toFixed(2),
        currency: vendorGroups[0]?.currency ?? null,
      },
    };
  }
}
