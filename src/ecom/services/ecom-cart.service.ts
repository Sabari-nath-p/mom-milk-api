import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Optional,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import {
  AddToCartDto,
  SetCartCountryDto,
  UpdateCartItemDto,
} from "../dto/cart.dto";
import { EcomAnalyticsTrackerService } from "./ecom-analytics-tracker.service";
import {
  ProductMarketAvailabilityResult,
  ProductMarketService,
} from "./product-market.service";

@Injectable()
export class EcomCartService {
  constructor(
    private prisma: PrismaService,
    @Optional() private analyticsTracker?: EcomAnalyticsTrackerService,
    @Optional() private productMarketService?: ProductMarketService,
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
                markets: { where: { isActive: true } },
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

    if (!cart) return { items: [], total: 0, countrySelected: false };

    const selectedCountry = cart.countryCode?.trim().toUpperCase() || null;

    let currency: string | null = null;
    const enrichedItems = cart.items.map((item) => {
      const market = selectedCountry
        ? (item.product.markets ?? []).find(
            (m: any) =>
              m.countryCode?.toUpperCase() === selectedCountry &&
              m.isActive &&
              m.isAvailable,
          )
        : undefined;

      const unitPrice = market
        ? Number(
            (market.price instanceof Prisma.Decimal
              ? market.price
              : new Prisma.Decimal(String(market.price))
            ).toFixed(2),
          )
        : item.variant
          ? item.variant.price
          : item.product.basePrice;

      if (market?.currency && !currency) currency = market.currency;

      return {
        ...item,
        unitPrice,
        currency: market?.currency ?? null,
      };
    });

    const total = +enrichedItems
      .reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
      .toFixed(2);

    return {
      ...cart,
      items: enrichedItems,
      total,
      currency,
      countrySelected: Boolean(selectedCountry),
    };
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

    let availableStock = product.stock;
    if (dto.variantId) {
      const variant = await this.prisma.ecomProductVariant.findFirst({
        where: { id: dto.variantId, productId: dto.productId, isActive: true },
      });
      if (!variant) {
        throw new NotFoundException("Variant not found or inactive");
      }
      availableStock = product.hasVariants ? variant.stock : product.stock;
    }

    const existingItem = await this.prisma.ecomCartItem.findFirst({
      where: {
        cartId: cart.id,
        productId: dto.productId,
        variantId: dto.variantId ?? null,
      },
    });

    const targetQty = (existingItem?.quantity ?? 0) + dto.quantity;
    if (availableStock < targetQty) {
      throw new BadRequestException(
        `Only ${availableStock} units available in stock`,
      );
    }

    if (cart.countryCode && this.productMarketService) {
      const avail = await this.productMarketService.checkProductAvailability({
        productId: dto.productId,
        variantId: dto.variantId ?? null,
        quantity: targetQty,
        countryCode: cart.countryCode,
      });
      if (!avail.available) {
        throw new BadRequestException({
          message: avail.message,
          reason: avail.reason,
          productId: dto.productId,
        });
      }
    }

    if (existingItem) {
      const updated = await this.prisma.ecomCartItem.update({
        where: { id: existingItem.id },
        data: { quantity: targetQty },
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
      include: { product: true, variant: true },
    });
    if (!item) throw new NotFoundException("Cart item not found");

    if (dto.quantity === 0) {
      return this.prisma.ecomCartItem.delete({ where: { id: itemId } });
    }

    if (!item.product?.isActive) {
      throw new BadRequestException("Product is no longer active");
    }

    const availableStock = item.product.hasVariants
      ? (item.variant?.stock ?? 0)
      : item.product.stock;

    if (availableStock < dto.quantity) {
      throw new BadRequestException(
        `Only ${availableStock} units available in stock`,
      );
    }

    if (cart.countryCode && this.productMarketService) {
      const avail = await this.productMarketService.checkProductAvailability({
        productId: item.productId,
        variantId: item.variantId,
        quantity: dto.quantity,
        countryCode: cart.countryCode,
      });
      if (!avail.available) {
        throw new BadRequestException({
          message: avail.message,
          reason: avail.reason,
          productId: item.productId,
        });
      }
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

  async getCartWithDestination(userId: number) {
    return this.prisma.ecomCart.findUnique({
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
  }

  async setCountryDestination(userId: number, dto: SetCartCountryDto) {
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

    const validation = await this.validateCart(userId, updated.countryCode ?? undefined);

    return {
      cartId: updated.id,
      countryCode: updated.countryCode,
      regionCode: updated.regionCode,
      cityName: updated.cityName,
      postalCode: updated.postalCode,
      ...validation,
    };
  }

  async validateCart(userId: number, overrideCountryCode?: string) {
    const cart = await this.prisma.ecomCart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: {
              include: {
                vendor: { select: { id: true, storeName: true } },
              },
            },
            variant: true,
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    const countryCode = (
      overrideCountryCode ??
      cart?.countryCode ??
      ""
    )
      .trim()
      .toUpperCase();

    if (!cart || cart.items.length === 0) {
      return {
        valid: false,
        reason: "EMPTY_CART",
        countrySelected: Boolean(countryCode),
        countryCode: countryCode || null,
        items: [],
        invalidItems: [],
      };
    }

    if (!countryCode) {
      return {
        valid: false,
        reason: "COUNTRY_NOT_SELECTED",
        countrySelected: false,
        countryCode: null,
        items: cart.items.map((item) => ({
          cartItemId: item.id,
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity,
          available: false,
          reason: "COUNTRY_NOT_SELECTED",
        })),
        invalidItems: cart.items.map((item) => ({
          cartItemId: item.id,
          productId: item.productId,
          reason: "COUNTRY_NOT_SELECTED",
        })),
      };
    }

    if (!this.productMarketService) {
      throw new BadRequestException(
        "Product market availability service is unavailable",
      );
    }

    const itemResults: Array<{
      cartItem: any;
      availability: ProductMarketAvailabilityResult;
    }> = [];

    for (const item of cart.items) {
      const availability =
        await this.productMarketService.checkProductAvailability({
          productId: item.productId,
          variantId: item.variantId,
          quantity: item.quantity,
          countryCode,
        });
      itemResults.push({ cartItem: item, availability });
    }

    const invalidItems = itemResults
      .filter((r) => !r.availability.available)
      .map((r) => ({
        cartItemId: r.cartItem.id,
        productId: r.cartItem.productId,
        productName: r.cartItem.product.name,
        variantId: r.cartItem.variantId,
        quantity: r.cartItem.quantity,
        reason: r.availability.reason,
        message: r.availability.message,
      }));

    let subtotal = new Prisma.Decimal(0);
    for (const r of itemResults) {
      if (r.availability.marketPrice) {
        subtotal = subtotal.plus(
          new Prisma.Decimal(r.availability.marketPrice).mul(r.cartItem.quantity),
        );
      }
    }

    return {
      valid: invalidItems.length === 0,
      countrySelected: true,
      countryCode,
      currency:
        itemResults.find((r) => r.availability.currency)?.availability.currency ??
        null,
      subtotal: subtotal.toDecimalPlaces(2).toFixed(2),
      items: itemResults.map((r) => ({
        cartItemId: r.cartItem.id,
        productId: r.cartItem.productId,
        productName: r.cartItem.product.name,
        vendorId: r.cartItem.product.vendorId,
        vendorName: r.cartItem.product.vendor?.storeName,
        variantId: r.cartItem.variantId,
        quantity: r.cartItem.quantity,
        ...r.availability,
      })),
      invalidItems,
    };
  }
}
