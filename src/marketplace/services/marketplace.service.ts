import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import {
  GeolocationService,
  ResolvedBrowseLocation,
} from "../../requests/services/geolocation.service";
import {
  DEFAULT_CURRENCY,
  countDecimalPlaces,
  currencyFromCountry,
  getCurrencyDecimals,
  normalizeCountryCode,
  resolveCurrencyByCode,
  toDecimalNumber,
  toPublicBrowseLocation,
} from "../../common/location.util";
import {
  CreateListingDto,
  UpdateListingDto,
  UpdateListingStatusDto,
  ListingQueryDto,
} from "../dto/listing.dto";
import {
  MarketplaceCategory,
  MarketplaceCondition,
  MarketplaceListingStatus,
  UserType,
} from "@prisma/client";

import { ChatService } from "../../chat/chat.service";
import { NotificationsService } from "../../notifications/notifications.service";

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Safely JSON-parse a string; returns the fallback on failure. */
function tryParseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** Deserialize JSON-stored array fields on a raw listing from Prisma. */
function deserializeListingArrays(listing: any) {
  if (!listing) return listing;
  return {
    ...listing,
    materials: tryParseJson<string[]>(listing.materials, []),
    colors: tryParseJson<string[]>(listing.colors, []),
    boxContains: tryParseJson<string[]>(listing.boxContains, []),
  };
}

// ─── Currency helpers ────────────────────────────────────────────────────────
// Shared via ../../common/location.util (currencyFromCountry, normalizeCountryCode)

function extractProductCategory(category: unknown): string | null {
  if (typeof category === "string") return category.trim() || null;
  if (category && typeof category === "object" && "name" in category) {
    const name = (category as { name?: unknown }).name;
    return typeof name === "string" ? name.trim() || null : null;
  }
  return null;
}

function productMatchesMarketplaceCategory(
  productCategoryName: string | null | undefined,
  requestedCategory: MarketplaceCategory,
): boolean {
  const normName = (productCategoryName ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

  if (requestedCategory === MarketplaceCategory.OTHER) {
    return !normName || normName.includes("OTHER");
  }
  if (!normName) return false;

  const exactPhrase = requestedCategory.replace(/_/g, " ");
  if (normName === exactPhrase || normName.includes(exactPhrase)) return true;

  const keywordMap: Record<MarketplaceCategory, string[]> = {
    CRADLES: ["CRADLE", "CRIB", "BASSINET"],
    TOYS: ["TOY", "PLAY", "RATTLE"],
    CLOTHING: ["CLOTH", "APPAREL", "ONESIE", "WEAR", "SWADDLE", "ROMPER"],
    STROLLERS: ["STROLLER", "PRAM", "BUGGY"],
    CAR_SEATS: ["CAR SEAT", "CARSEAT", "BOOSTER"],
    FEEDING: ["FEED", "BOTTLE", "PUMP", "UTENSIL", "BIB"],
    BATH: ["BATH", "TOWEL", "SOAP", "WASH"],
    SAFETY: ["SAFETY", "MONITOR", "GATE", "LOCK"],
    BOOKS: ["BOOK"],
    EDUCATIONAL: ["EDUCAT", "LEARN"],
    MILK: ["MILK"],
    BREAST_MILK: ["BREAST MILK", "BREASTMILK"],
    FORMULA: ["FORMULA"],
    OTHER: ["OTHER"],
  };

  return (keywordMap[requestedCategory] ?? []).some((kw) =>
    normName.includes(kw),
  );
}

/** Attach poster meta (lastWsConnectedAt, totalListingsCount), isFromVendor, distance, decimal prices, and currency. */
function enrichListing(
  listing: any,
  distanceKm?: number | null,
  currency?: { symbol: string; code: string },
) {
  const deserialized = deserializeListingArrays(listing);
  const user = deserialized.user ?? {};
  const resolvedCurrency =
    currency ??
    (deserialized.currencyCode
      ? {
          code: deserialized.currencyCode,
          symbol:
            deserialized.currencySymbol ??
            resolveCurrencyByCode(deserialized.currencyCode)?.symbol ??
            DEFAULT_CURRENCY.symbol,
        }
      : DEFAULT_CURRENCY);

  return {
    ...deserialized,
    price: toDecimalNumber(deserialized.price) ?? 0,
    originPrice: toDecimalNumber(deserialized.originPrice),
    currencyCode: resolvedCurrency.code,
    currencySymbol: resolvedCurrency.symbol,
    isFromVendor: false,
    user: {
      ...user,
      totalListingsCount: user._count?.marketplaceListings ?? null,
      _count: undefined,
    },
    // Always include distanceKm; null when no zipcode was queried or coords not found
    distanceKm: distanceKm !== undefined ? distanceKm : null,
    // Currency stored on listing or resolved from zipcode country; defaults to USD
    currency: resolvedCurrency,
  };
}

/** Map an active EcomProduct to the unified marketplace listing shape with isFromVendor = true. */
function mapVendorProductToListing(
  product: any,
  options: {
    distanceKm?: number | null;
    currency?: { symbol: string; code: string };
    price?: number;
    placeName?: string | null;
  } = {},
) {
  const vendor = product.vendor ?? {};
  const availableStock = product.hasVariants
    ? (product.variants ?? []).reduce(
        (sum: number, v: any) => sum + (v.stock ?? 0),
        0,
      )
    : (product.stock ?? 0);

  const categoryName = extractProductCategory(product.category);
  const resolvedCurrency = options.currency ?? DEFAULT_CURRENCY;

  return {
    id: product.id,
    productId: product.id,
    vendorId: product.vendorId,
    userId: vendor.userId ?? vendor.user?.id ?? null,
    isFromVendor: true,
    title: product.name,
    description: product.description ?? null,
    price: toDecimalNumber(options.price ?? product.basePrice) ?? 0,
    currencyCode: resolvedCurrency.code,
    currencySymbol: resolvedCurrency.symbol,
    quantity: null,
    stock: availableStock,
    hasVariants: Boolean(product.hasVariants),
    category: categoryName ?? MarketplaceCategory.OTHER,
    ecomCategory: categoryName,
    condition: MarketplaceCondition.NEW,
    zipcode: product.zipcode,
    placeName: options.placeName ?? product.zipcode,
    originPrice: null,
    purchasedOn: null,
    brand: null,
    materials: [],
    colors: [],
    dimensions: null,
    boxContains: [],
    isDonation: false,
    isFeatured: false,
    status: MarketplaceListingStatus.ACTIVE,
    donorBabyAge: null,
    images: (product.images ?? []).map((img: any) => ({
      id: img.id,
      productId: img.productId,
      variantId: img.variantId ?? null,
      url: img.url,
      altText: img.altText ?? null,
      isPrimary: img.isPrimary,
      sortOrder: img.sortOrder,
      createdAt: img.createdAt,
      updatedAt: img.updatedAt,
    })),
    user: {
      id: vendor.user?.id ?? vendor.userId ?? null,
      name: vendor.storeName ?? vendor.user?.name ?? "Vendor Store",
      zipcode: vendor.zipcode ?? product.zipcode,
      lastWsConnectedAt: vendor.user?.lastWsConnectedAt ?? null,
      totalListingsCount: null,
    },
    vendor: {
      id: vendor.id,
      userId: vendor.userId ?? vendor.user?.id ?? null,
      storeName: vendor.storeName,
      logoUrl: vendor.logoUrl ?? null,
      zipcode: vendor.zipcode ?? product.zipcode,
      isVerified: Boolean(vendor.isVerified),
    },
    _count: {
      savedBy: 0,
      reviews: product._count?.reviews ?? 0,
    },
    distanceKm: options.distanceKm !== undefined ? options.distanceKm : null,
    currency: options.currency ?? DEFAULT_CURRENCY,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

// ─── Prisma include ───────────────────────────────────────────────────────────

const LISTING_INCLUDE = {
  user: {
    select: {
      id: true,
      name: true,
      zipcode: true,
      lastWsConnectedAt: true,
      _count: { select: { marketplaceListings: true } },
    },
  },
  images: { orderBy: { sortOrder: "asc" as const } },
  _count: { select: { savedBy: true } },
};

@Injectable()
export class MarketplaceService {
  constructor(
    private prisma: PrismaService,
    private geoService: GeolocationService,
    private chatService: ChatService,
    private notificationsService: NotificationsService,
  ) {}

  // ─── Purchase / Chat ────────────────────────────────────────────────────────
  
  async initiatePurchaseChat(buyerId: number, listingId: number) {
    const listing = await this.prisma.marketplaceListing.findUnique({
      where: { id: listingId },
    });

    if (!listing || listing.status !== MarketplaceListingStatus.ACTIVE) {
      throw new NotFoundException("Active listing not found");
    }

    if (listing.userId === buyerId) {
      throw new BadRequestException("You cannot buy your own listing");
    }

    const title = listing.title;
    const qtyStr = listing.quantity ? ` (Quantity: ${listing.quantity} mls)` : "";
    const content = `Hi, I'm interested in buying your marketplace listing: "${title}"${qtyStr}.`;

    // Send the initial message and create session
    const message = await this.chatService.sendMessage(buyerId, {
      recipientId: listing.userId,
      content,
    });

    return {
      success: true,
      sessionId: message.sessionId,
      message: "Chat session started",
    };
  }

  // ─── Listings ─────────────────────────────────────────────────────────────

  private normalizeImagesInput(images: unknown) {
    if (!Array.isArray(images)) return undefined;

    const normalized = images
      .map((img: any) => {
        if (typeof img === "string") {
          return { url: img };
        }

        if (!img || typeof img !== "object") return null;
        if (typeof img.url !== "string" || img.url.trim() === "") return null;

        const sortOrderNumber =
          img.sortOrder === undefined ||
          img.sortOrder === null ||
          img.sortOrder === ""
            ? undefined
            : Number(img.sortOrder);

        const isPrimaryValue =
          img.isPrimary === "true"
            ? true
            : img.isPrimary === "false"
              ? false
              : img.isPrimary;

        return {
          url: img.url,
          ...(typeof isPrimaryValue === "boolean"
            ? { isPrimary: isPrimaryValue }
            : {}),
          ...(Number.isFinite(sortOrderNumber)
            ? { sortOrder: Math.floor(sortOrderNumber) }
            : {}),
        };
      })
      .filter(Boolean);

    return normalized as {
      url: string;
      isPrimary?: boolean;
      sortOrder?: number;
    }[];
  }

  /** Serialize array fields to JSON strings for MySQL storage. */
  private serializeArrayFields(dto: Partial<CreateListingDto>) {
    return {
      ...(dto.materials !== undefined && {
        materials: JSON.stringify(dto.materials),
      }),
      ...(dto.colors !== undefined && {
        colors: JSON.stringify(dto.colors),
      }),
      ...(dto.boxContains !== undefined && {
        boxContains: JSON.stringify(dto.boxContains),
      }),
    };
  }

  private async resolveListingCurrency(
    userId: number,
    params: {
      currency?: string;
      currencyCode?: string;
      country?: string;
      zipDataCountry?: string | null;
      existingCurrencyCode?: string | null;
      existingCurrencySymbol?: string | null;
    },
  ): Promise<{ symbol: string; code: string }> {
    const explicitCode = (params.currencyCode ?? params.currency)?.trim();
    if (explicitCode) {
      const resolved = resolveCurrencyByCode(explicitCode);
      if (!resolved) {
        throw new BadRequestException(
          `Unsupported currency code "${explicitCode}"`,
        );
      }
      return resolved;
    }

    if (params.country?.trim()) {
      return currencyFromCountry(params.country);
    }

    if (params.zipDataCountry) {
      return currencyFromCountry(params.zipDataCountry);
    }

    if (params.existingCurrencyCode) {
      return {
        code: params.existingCurrencyCode,
        symbol:
          params.existingCurrencySymbol ??
          resolveCurrencyByCode(params.existingCurrencyCode)?.symbol ??
          DEFAULT_CURRENCY.symbol,
      };
    }

    if (this.prisma.userAddress?.findFirst) {
      const address = await this.prisma.userAddress.findFirst({
        where: { userId },
        orderBy: [
          { isDefault: "desc" },
          { updatedAt: "desc" },
          { createdAt: "desc" },
        ],
        select: { country: true, zipcode: true },
      });
      if (address) {
        if (address.country) {
          return currencyFromCountry(address.country);
        }
        if (address.zipcode && this.geoService?.getZipCodeCoordinates) {
          const addrZip = await this.geoService.getZipCodeCoordinates(
            address.zipcode,
            { allowExternalLookup: false },
          );
          if (addrZip?.country) {
            return currencyFromCountry(addrZip.country);
          }
        }
      }
    }

    return DEFAULT_CURRENCY;
  }

  private normalizeListingMoney(
    value: number | undefined,
    fieldName: string,
    currencyCode: string,
  ): string | undefined {
    if (value === undefined) return undefined;
    if (!Number.isFinite(value) || value < 0) {
      throw new BadRequestException(`${fieldName} must be a non-negative number`);
    }
    const maxDecimals = getCurrencyDecimals(currencyCode);
    if (countDecimalPlaces(value) > maxDecimals) {
      throw new BadRequestException(
        `${fieldName} supports at most ${maxDecimals} decimal place${maxDecimals === 1 ? "" : "s"} for ${currencyCode}`,
      );
    }
    return value.toFixed(maxDecimals);
  }

  private storedListingCurrency(listing: {
    currencyCode?: string | null;
    currencySymbol?: string | null;
  }): { symbol: string; code: string } | null {
    if (!listing?.currencyCode) return null;
    const code = listing.currencyCode.trim().toUpperCase();
    if (!code) return null;
    return {
      code,
      symbol:
        listing.currencySymbol ??
        resolveCurrencyByCode(code)?.symbol ??
        DEFAULT_CURRENCY.symbol,
    };
  }

  async create(userId: number, dto: CreateListingDto) {
    const {
      images,
      materials,
      colors,
      boxContains,
      currency,
      currencyCode,
      country,
      price,
      originPrice,
      ...listingData
    } = dto;
    const normalizedImages = this.normalizeImagesInput(images);

    // Resolve placeName and country from ZipCode table in a single lookup
    let placeName = dto.placeName;
    let zipData: {
      placeName: string;
      country: string;
    } | null = null;
    if (dto.zipcode && (!placeName || (!currency && !currencyCode && !country))) {
      zipData = await this.geoService.getZipCodeCoordinates(dto.zipcode);
      if (!placeName) {
        placeName = zipData?.placeName ?? dto.zipcode;
      }
    }

    const resolvedCurrency = await this.resolveListingCurrency(userId, {
      currency,
      currencyCode,
      country,
      zipDataCountry: zipData?.country,
    });

    const normalizedPrice = listingData.isDonation
      ? (0).toFixed(getCurrencyDecimals(resolvedCurrency.code))
      : this.normalizeListingMoney(price, "price", resolvedCurrency.code);
    const normalizedOriginPrice = this.normalizeListingMoney(
      originPrice,
      "originPrice",
      resolvedCurrency.code,
    );

    const raw = await this.prisma.marketplaceListing.create({
      data: {
        userId,
        ...listingData,
        price: normalizedPrice!,
        ...(normalizedOriginPrice !== undefined && {
          originPrice: normalizedOriginPrice,
        }),
        currencyCode: resolvedCurrency.code,
        currencySymbol: resolvedCurrency.symbol,
        placeName,
        // Serialize array fields
        ...(materials !== undefined && { materials: JSON.stringify(materials) }),
        ...(colors !== undefined && { colors: JSON.stringify(colors) }),
        ...(boxContains !== undefined && {
          boxContains: JSON.stringify(boxContains),
        }),
        images: normalizedImages ? { create: normalizedImages } : undefined,
      },
      include: LISTING_INCLUDE,
    });

    // Notify nearby users about the new listing (fire-and-forget)
    const listingZipcode = dto.zipcode;
    if (listingZipcode) {
      const listingTitle = dto.title ?? "New Listing";
      this.notificationsService
        .notifyNearbyUsers({
          sourceZipcode: listingZipcode,
          maxDistanceKm: 20,
          targetUserTypes: [UserType.DONOR, UserType.BUYER],
          excludeUserId: userId,
          emailSubject: "New Listing in Your Area – Mom's Milk",
          emailHtml: (name) => `
            <h2>Hi ${name}!</h2>
            <p>A new item, <strong>${listingTitle}</strong>, has just been listed near your area on Mom's Milk Marketplace.</p>
            <p>Log in to your account to browse the listing.</p>
            <p>Best regards,<br>Mom's Milk Team</p>
          `,
          pushTitle: "New Listing Nearby",
          pushBody: `"${listingTitle}" was just listed near you`,
          pushData: {
            type: "NEW_LISTING",
            listingId: raw.id.toString(),
          },
        })
        .catch((err) =>
          console.error("Error notifying users of new listing:", err),
        );
    }

    return enrichListing(raw, null, resolvedCurrency);
  }

  async update(userId: number, listingId: number, dto: UpdateListingDto) {
    const listing = await this.ensureOwner(userId, listingId);

    if (listing.status === MarketplaceListingStatus.REMOVED) {
      throw new BadRequestException("Removed listings cannot be edited");
    }

    if (listing.status === MarketplaceListingStatus.SOLD) {
      throw new BadRequestException("Sold listings cannot be edited");
    }

    const {
      images,
      materials,
      colors,
      boxContains,
      currency,
      currencyCode,
      country,
      price,
      originPrice,
      ...listingData
    } = dto;
    const normalizedImages = this.normalizeImagesInput(images);

    // Auto-resolve placeName and country if zipcode is updated
    let resolvedPlaceName: string | undefined;
    let zipData: { placeName: string; country: string } | null = null;
    if (dto.zipcode) {
      zipData = await this.geoService.getZipCodeCoordinates(dto.zipcode);
      if (!dto.placeName) {
        resolvedPlaceName = zipData?.placeName ?? dto.zipcode;
      }
    }

    const resolvedCurrency = await this.resolveListingCurrency(userId, {
      currency,
      currencyCode,
      country,
      zipDataCountry:
        dto.zipcode && dto.zipcode !== listing.zipcode
          ? zipData?.country
          : null,
      existingCurrencyCode: listing.currencyCode,
      existingCurrencySymbol: listing.currencySymbol,
    });

    // Determine final isDonation status to enforce price rules
    const finalIsDonation =
      listingData.isDonation !== undefined
        ? listingData.isDonation
        : listing.isDonation;

    const normalizedPrice = finalIsDonation
      ? (0).toFixed(getCurrencyDecimals(resolvedCurrency.code))
      : this.normalizeListingMoney(price, "price", resolvedCurrency.code);
    const normalizedOriginPrice = this.normalizeListingMoney(
      originPrice,
      "originPrice",
      resolvedCurrency.code,
    );

    const shouldPersistCurrency =
      currency !== undefined ||
      currencyCode !== undefined ||
      country !== undefined ||
      Boolean(dto.zipcode && dto.zipcode !== listing.zipcode && zipData?.country);

    const imagesUpdate =
      images !== undefined
        ? {
            deleteMany: {},
            ...(normalizedImages && normalizedImages.length > 0
              ? { create: normalizedImages }
              : {}),
          }
        : undefined;

    const raw = await this.prisma.marketplaceListing.update({
      where: { id: listingId },
      data: {
        ...listingData,
        ...(normalizedPrice !== undefined && { price: normalizedPrice }),
        ...(normalizedOriginPrice !== undefined && {
          originPrice: normalizedOriginPrice,
        }),
        ...(shouldPersistCurrency && {
          currencyCode: resolvedCurrency.code,
          currencySymbol: resolvedCurrency.symbol,
        }),
        ...(resolvedPlaceName !== undefined
          ? { placeName: resolvedPlaceName }
          : {}),
        ...(imagesUpdate !== undefined ? { images: imagesUpdate } : {}),
        // Serialize array fields only when explicitly provided
        ...(materials !== undefined && { materials: JSON.stringify(materials) }),
        ...(colors !== undefined && { colors: JSON.stringify(colors) }),
        ...(boxContains !== undefined && {
          boxContains: JSON.stringify(boxContains),
        }),
      },
      include: LISTING_INCLUDE,
    });
    return enrichListing(raw, null, resolvedCurrency);
  }

  async delete(userId: number, listingId: number) {
    await this.ensureOwner(userId, listingId);
    return this.prisma.marketplaceListing.delete({ where: { id: listingId } });
  }

  private async resolveEffectiveLocation(params: {
    userId?: number | null;
    addressId?: number;
    zipcode?: string;
    pincode?: string;
    country?: string;
    latitude?: number;
    longitude?: number;
  }): Promise<ResolvedBrowseLocation> {
    if (this.geoService?.resolveBrowseLocation) {
      return this.geoService.resolveBrowseLocation(params);
    }

    const explicitZip =
      params.zipcode?.trim() || params.pincode?.trim() || undefined;
    const explicitCountry = params.country?.trim() || undefined;
    if (
      !explicitZip &&
      !explicitCountry &&
      params.latitude === undefined &&
      params.longitude === undefined
    ) {
      return {
        source: "none",
        addressId: null,
        zipcode: null,
        postalCode: null,
        country: null,
        countryCode: null,
        state: null,
        latitude: null,
        longitude: null,
        placeName: null,
        currency: currencyFromCountry(null),
      };
    }

    const qc =
      explicitZip && this.geoService?.getZipCodeCoordinates
        ? await this.geoService.getZipCodeCoordinates(explicitZip, {
            allowExternalLookup: false,
          })
        : null;
    const resolvedCountry = explicitCountry ?? qc?.country ?? null;
    const countryCode = normalizeCountryCode(resolvedCountry);
    return {
      source: params.latitude !== undefined ? "coordinates" : "query",
      addressId: null,
      zipcode: explicitZip ?? null,
      postalCode: explicitZip ?? null,
      country: resolvedCountry,
      countryCode,
      state: null,
      latitude: params.latitude ?? qc?.latitude ?? null,
      longitude: params.longitude ?? qc?.longitude ?? null,
      placeName: qc?.placeName ?? null,
      currency: currencyFromCountry(countryCode ?? resolvedCountry),
    };
  }

  async getVendorProductDetail(
    productId: number,
    optionsOrZipcode?:
      | string
      | {
          zipcode?: string;
          pincode?: string;
          addressId?: number;
          userId?: number | null;
          latitude?: number;
          longitude?: number;
        },
  ) {
    const options =
      typeof optionsOrZipcode === "string"
        ? { zipcode: optionsOrZipcode }
        : (optionsOrZipcode ?? {});
    const resolvedLoc = await this.resolveEffectiveLocation({
      userId: options.userId,
      addressId: options.addressId,
      zipcode: options.zipcode,
      pincode: options.pincode,
      latitude: options.latitude,
      longitude: options.longitude,
    });
    const queryZipcode = resolvedLoc.zipcode;

    const product = await this.prisma.ecomProduct.findUnique({
      where: { id: productId },
      include: {
        vendor: {
          select: {
            id: true,
            userId: true,
            storeName: true,
            logoUrl: true,
            zipcode: true,
            address: true,
            isVerified: true,
            isActive: true,
            user: {
              select: {
                id: true,
                name: true,
                lastWsConnectedAt: true,
              },
            },
          },
        },
        images: {
          where: { variantId: null },
          orderBy: { sortOrder: "asc" },
        },
        variants: {
          where: { isActive: true },
          orderBy: { id: "asc" },
          include: {
            images: { orderBy: { sortOrder: "asc" } },
          },
        },
        reviews: {
          where: { isHidden: false },
          orderBy: [{ isVerifiedPurchase: "desc" }, { createdAt: "desc" }],
          take: 10,
          include: {
            user: { select: { id: true, name: true } },
            replies: {
              orderBy: { createdAt: "asc" },
              include: {
                user: { select: { id: true, name: true } },
              },
            },
          },
        },
        _count: { select: { reviews: true } },
      },
    });

    if (!product || !product.isActive || !product.vendor?.isActive) {
      throw new NotFoundException("Vendor product not found");
    }

    const productZipcode = product.zipcode ?? product.vendor.zipcode ?? null;

    const zipData = productZipcode
      ? await this.geoService.getZipCodeCoordinates(productZipcode, {
          allowExternalLookup: false,
        })
      : null;

    const distanceKm = await this.resolveDetailDistance(
      resolvedLoc,
      productZipcode,
      zipData,
    );

    const currency = currencyFromCountry(zipData?.country);
    const placeName = zipData?.placeName ?? product.vendor.address ?? productZipcode;

    if (this.prisma.ecomProduct?.update) {
      this.prisma.ecomProduct
        .update({
          where: { id: product.id },
          data: { views: { increment: 1 } },
        })
        .catch(() => undefined);
    }

    const activeVariants = (product.variants ?? []).map((v: any) => ({
      ...v,
      price: Number(v.price),
      stock: v.stock ?? 0,
      images: v.images ?? [],
    }));

    const baseMapped = mapVendorProductToListing(product, {
      distanceKm,
      currency,
      price: product.basePrice,
      placeName,
    });

    return {
      ...baseMapped,
      isFromVendor: true,
      name: product.name,
      basePrice: product.basePrice,
      tags: product.tags ?? null,
      averageRating: product.averageRating ?? 0,
      totalReviews: product.totalReviews ?? 0,
      views: product.views ?? 0,
      impressions: product.impressions ?? 0,
      variants: activeVariants,
      reviews: product.reviews ?? [],
    };
  }

  async getOne(
    listingId: number,
    optionsOrZipcode?:
      | string
      | {
          zipcode?: string;
          pincode?: string;
          addressId?: number;
          userId?: number | null;
          isFromVendor?: boolean;
          latitude?: number;
          longitude?: number;
        },
  ) {
    const options =
      typeof optionsOrZipcode === "string"
        ? { zipcode: optionsOrZipcode }
        : (optionsOrZipcode ?? {});

    if (options.isFromVendor === true) {
      return this.getVendorProductDetail(listingId, options);
    }

    const resolvedLoc = await this.resolveEffectiveLocation({
      userId: options.userId,
      addressId: options.addressId,
      zipcode: options.zipcode,
      pincode: options.pincode,
      latitude: options.latitude,
      longitude: options.longitude,
    });
    const listing = await this.prisma.marketplaceListing.findUnique({
      where: { id: listingId },
      include: {
        ...LISTING_INCLUDE,
        savedBy: { select: { userId: true } },
      },
    });
    if (!listing || listing.status === MarketplaceListingStatus.REMOVED) {
      throw new NotFoundException("Listing not found");
    }

    // Resolve currency from listing's zipcode country
    const zipData = await this.geoService.getZipCodeCoordinates(
      listing.zipcode,
      { allowExternalLookup: false },
    );

    // Compute straight-line distance from coordinates or query zipcode
    const distanceKm = await this.resolveDetailDistance(
      resolvedLoc,
      listing.zipcode,
      zipData,
    );
    // Prefer currency persisted on listing; fallback to listing zipcode country
    const currency =
      this.storedListingCurrency(listing) ??
      currencyFromCountry(zipData?.country);

    return enrichListing(listing, distanceKm, currency);
  }

  async browse(query: ListingQueryDto, userId?: number | null) {
    const {
      search,
      category,
      condition,
      addressId,
      zipcode,
      pincode,
      country,
      latitude,
      longitude,
      lat,
      lng,
      lon,
      strictCountry,
      countryStrict,
      radiusKm,
      minPrice,
      maxPrice,
      isFeatured,
      isFromVendor,
      page = 1,
      limit = 20,
      sortBy = "newest",
    } = query;
    const {
      page: safePage,
      limit: safeLimit,
      skip,
    } = this.normalizePagination(page, limit);

    const strictCountryEnabled = Boolean(strictCountry ?? countryStrict);

    // ── Geo setup (OSM reverse geocoding / selected address / zipcode / country)
    const location = await this.resolveEffectiveLocation({
      userId,
      addressId,
      zipcode,
      pincode,
      country,
      latitude: latitude ?? lat,
      longitude: longitude ?? lng ?? lon,
    });
    const effectiveZipcode = location.zipcode;
    const queryCountry = location.countryCode;
    const queryCoords =
      location.latitude !== null && location.longitude !== null
        ? { lat: location.latitude, lon: location.longitude }
        : null;
    const isCoordinateQuery =
      location.source === "coordinates" && queryCoords !== null;

    let zipcodeFilter: string[] | undefined;
    if (!isCoordinateQuery && effectiveZipcode && radiusKm !== undefined) {
      const nearby = await this.geoService.findNearbyZipCodes(
        effectiveZipcode,
        radiusKm,
      );
      zipcodeFilter = nearby.map((z) => z.zipcode);
    }

    const enforceCountryOrExactZip =
      Boolean(queryCountry) ||
      location.source === "coordinates" ||
      Boolean(effectiveZipcode && location.source !== "userProfile");
    const enforceVendorCountryFilter = enforceCountryOrExactZip;
    const enforceP2PCountryFilter =
      strictCountryEnabled && enforceCountryOrExactZip;
    const exactZipOnlyForVendor =
      radiusKm === undefined &&
      !queryCountry &&
      location.source !== "coordinates" &&
      Boolean(effectiveZipcode && location.source !== "userProfile");
    const exactZipOnlyForP2P =
      strictCountryEnabled && exactZipOnlyForVendor;

    // ── DB-level sort (price / newest) ─────────────────────────────────────────
    let p2pOrderBy: any = { createdAt: "desc" };
    let vendorOrderBy: any = { createdAt: "desc" };
    if (sortBy === "price_asc") {
      p2pOrderBy = { price: "asc" };
      vendorOrderBy = { basePrice: "asc" };
    } else if (sortBy === "price_desc") {
      p2pOrderBy = { price: "desc" };
      vendorOrderBy = { basePrice: "desc" };
    }

    const isDistanceSort = sortBy === "distance_asc";
    const p2pEmptyFromRadius =
      zipcodeFilter !== undefined && zipcodeFilter.length === 0;
    const includeP2P = isFromVendor !== true && !p2pEmptyFromRadius;
    const includeVendorProducts =
      isFromVendor !== false &&
      isFeatured !== true &&
      (!condition || condition === MarketplaceCondition.NEW);

    const priceRangeFilter =
      minPrice !== undefined || maxPrice !== undefined
        ? {
            ...(minPrice !== undefined && { gte: minPrice }),
            ...(maxPrice !== undefined && { lte: maxPrice }),
          }
        : undefined;

    const p2pWhere: any = {
      status: MarketplaceListingStatus.ACTIVE,
      ...(category && { category }),
      ...(condition && { condition }),
      ...(zipcodeFilter &&
        zipcodeFilter.length > 0 && { zipcode: { in: zipcodeFilter } }),
      ...(exactZipOnlyForP2P && effectiveZipcode && { zipcode: effectiveZipcode }),
      ...(isFeatured !== undefined && { isFeatured }),
      ...(priceRangeFilter && { price: priceRangeFilter }),
      ...(search && {
        OR: [
          { title: { contains: search } },
          { description: { contains: search } },
        ],
      }),
    };

    const vendorWhere: any = {
      isActive: true,
      vendor: { isActive: true },
      ...(exactZipOnlyForVendor &&
        effectiveZipcode && { zipcode: effectiveZipcode }),
      ...(priceRangeFilter && { basePrice: priceRangeFilter }),
      ...(search && {
        OR: [
          { name: { contains: search } },
          { description: { contains: search } },
          { tags: { contains: search } },
          { category: { contains: search } },
          { vendor: { storeName: { contains: search } } },
        ],
      }),
    };

    const needsInMemoryFiltering =
      Boolean(queryCoords) ||
      Boolean(category && includeVendorProducts) ||
      Boolean(queryCountry) ||
      location.source === "coordinates" ||
      Boolean(zipcodeFilter && queryCountry && includeVendorProducts);
    const mergedTopK = skip + safeLimit;

    const [p2pListings, p2pCount, vendorProducts, vendorCount] =
      await Promise.all([
        includeP2P
          ? this.prisma.marketplaceListing.findMany({
              where: p2pWhere,
              ...(needsInMemoryFiltering ? {} : { take: mergedTopK }),
              include: LISTING_INCLUDE,
              orderBy: p2pOrderBy,
            })
          : Promise.resolve([]),
        includeP2P && !needsInMemoryFiltering
          ? this.prisma.marketplaceListing.count({ where: p2pWhere })
          : Promise.resolve(0),
        includeVendorProducts && (this.prisma as any).ecomProduct?.findMany
          ? this.prisma.ecomProduct.findMany({
              where: vendorWhere,
              ...(needsInMemoryFiltering ? {} : { take: mergedTopK }),
              include: {
                vendor: {
                  select: {
                    id: true,
                    userId: true,
                    storeName: true,
                    logoUrl: true,
                    zipcode: true,
                    isVerified: true,
                    user: {
                      select: {
                        id: true,
                        name: true,
                        lastWsConnectedAt: true,
                      },
                    },
                  },
                },
                images: {
                  where: { variantId: null },
                  orderBy: { sortOrder: "asc" },
                },
                variants: {
                  where: { isActive: true },
                  select: { id: true, stock: true, price: true },
                },
                _count: { select: { reviews: true } },
              },
              orderBy: vendorOrderBy,
            })
          : Promise.resolve([]),
        includeVendorProducts &&
        !needsInMemoryFiltering &&
        (this.prisma as any).ecomProduct?.count
          ? this.prisma.ecomProduct.count({ where: vendorWhere })
          : Promise.resolve(0),
      ]);

    const applicableVendorProducts = (vendorProducts as any[]).filter(
      (product) => {
        if (
          category &&
          !productMatchesMarketplaceCategory(
            extractProductCategory(product.category),
            category,
          )
        ) {
          return false;
        }
        return true;
      },
    );

    // ── Fetch necessary zipcodes across BOTH P2P listings and vendor products ─
    const zipDataMap = new Map<
      string,
      { lat: number; lon: number; country: string; placeName?: string }
    >();
    const uniqueZips = Array.from(
      new Set(
        [
          ...p2pListings.map((l) => l.zipcode),
          ...applicableVendorProducts.map((p) => p.zipcode ?? p.vendor?.zipcode),
        ].filter(Boolean),
      ),
    ) as string[];

    if (uniqueZips.length > 0 && this.prisma.zipCode?.findMany) {
      const zips = await this.prisma.zipCode.findMany({
        where: { zipcode: { in: uniqueZips } },
        select: {
          zipcode: true,
          latitude: true,
          longitude: true,
          country: true,
          placeName: true,
        },
      });
      for (const z of zips) {
        zipDataMap.set(z.zipcode, {
          lat: z.latitude,
          lon: z.longitude,
          country: z.country,
          placeName: z.placeName,
        });
      }
    }

    const zipcodeSet =
      zipcodeFilter && zipcodeFilter.length > 0 ? new Set(zipcodeFilter) : null;

    const matchesCountryZip = (itemZip?: string | null): boolean => {
      if (effectiveZipcode && itemZip && itemZip === effectiveZipcode) {
        return true;
      }
      if (!queryCountry) {
        return !enforceCountryOrExactZip;
      }
      const zd = itemZip ? zipDataMap.get(itemZip) : undefined;
      return normalizeCountryCode(zd?.country) === queryCountry;
    };

    const computeDist = (itemZip?: string | null): number | null => {
      if (!queryCoords || !itemZip) return null;
      const data = zipDataMap.get(itemZip);
      if (!data) return null;
      return this.geoService.calculateDistance(
        queryCoords.lat,
        queryCoords.lon,
        data.lat,
        data.lon,
      );
    };

    // P2P marketplace listings: show across all countries sorted nearby-to-farther
    // by default; apply straight-line radiusKm if explicitly passed, and apply
    // country filtering only when strictCountry=true.
    let countryScopedP2P = p2pListings;
    if (isCoordinateQuery && radiusKm !== undefined) {
      countryScopedP2P = countryScopedP2P.filter((listing) => {
        const dist = computeDist(listing.zipcode);
        return dist !== null && dist <= radiusKm;
      });
    }
    if (enforceP2PCountryFilter) {
      countryScopedP2P = countryScopedP2P.filter((listing) =>
        matchesCountryZip(listing.zipcode),
      );
    }

    // Vendor products: continue strict country filtering (from OSM reverse geocoding or selected address/zipcode).
    const countryScopedVendors =
      enforceVendorCountryFilter
        ? applicableVendorProducts.filter((product) => {
            const pZip = product.zipcode ?? product.vendor?.zipcode;
            if (zipcodeSet && pZip && zipcodeSet.has(pZip)) return true;
            return matchesCountryZip(pZip);
          })
        : applicableVendorProducts;

    const enrichedP2P = countryScopedP2P.map((listing) => {
      const distanceKm = computeDist(listing.zipcode);
      const zipData = zipDataMap.get(listing.zipcode ?? "");
      const currency =
        this.storedListingCurrency(listing) ??
        currencyFromCountry(zipData?.country);
      return enrichListing(listing, distanceKm, currency);
    });

    const enrichedVendors = countryScopedVendors.map((product) => {
      const productZip = product.zipcode ?? product.vendor?.zipcode;
      const distanceKm = computeDist(productZip);
      const zipData = productZip ? zipDataMap.get(productZip) : undefined;
      const currency = currencyFromCountry(zipData?.country);
      return mapVendorProductToListing(product, {
        distanceKm,
        currency,
        price: product.basePrice,
        placeName: zipData?.placeName ?? productZip,
      });
    });

    const sortP2PByDistance = Boolean(queryCoords);

    let merged: any[];

    if (isDistanceSort && queryCoords) {
      merged = [...enrichedP2P, ...enrichedVendors].sort((a, b) => {
        const da = a.distanceKm ?? Infinity;
        const db = b.distanceKm ?? Infinity;
        return da - db;
      });
    } else if (sortBy === "price_asc") {
      merged = [...enrichedP2P, ...enrichedVendors].sort(
        (a, b) => Number(a.price) - Number(b.price),
      );
    } else if (sortBy === "price_desc") {
      merged = [...enrichedP2P, ...enrichedVendors].sort(
        (a, b) => Number(b.price) - Number(a.price),
      );
    } else {
      const sortedP2P = [...enrichedP2P].sort((a, b) => {
        if (sortP2PByDistance) {
          const diff = (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);
          if (diff !== 0) return diff;
        }
        return (
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      });
      const sortedVendors = [...enrichedVendors].sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

      if (sortedP2P.length > 0 && sortedVendors.length > 0) {
        merged = [];
        const maxLen = Math.max(sortedP2P.length, sortedVendors.length);
        for (let i = 0; i < maxLen; i++) {
          if (i < sortedP2P.length) merged.push(sortedP2P[i]);
          if (i < sortedVendors.length) merged.push(sortedVendors[i]);
        }
      } else {
        merged = [...sortedP2P, ...sortedVendors];
      }
    }

    const total = needsInMemoryFiltering
      ? merged.length
      : p2pCount + vendorCount;
    const pageItems = merged.slice(skip, skip + safeLimit);

    const locationInfo = toPublicBrowseLocation(location);

    return {
      data: pageItems,
      pagination: {
        currentPage: safePage,
        totalPages: Math.ceil(total / safeLimit),
        totalItems: total,
        itemsPerPage: safeLimit,
        hasNextPage: safePage < Math.ceil(total / safeLimit),
        hasPreviousPage: safePage > 1,
      },
      location: locationInfo,
    };
  }

  async updateStatus(
    userId: number,
    listingId: number,
    dto: UpdateListingStatusDto,
  ) {
    const listing = await this.ensureOwner(userId, listingId);

    if (listing.status === MarketplaceListingStatus.REMOVED) {
      throw new BadRequestException("Removed listings cannot be updated");
    }

    const updated = await this.prisma.marketplaceListing.update({
      where: { id: listingId },
      data: { status: dto.status },
      include: LISTING_INCLUDE,
    });
    return enrichListing(updated);
  }

  async getMyListings(userId: number, page = 1, limit = 20) {
    const {
      page: safePage,
      limit: safeLimit,
      skip,
    } = this.normalizePagination(page, limit);
    const [listings, total] = await Promise.all([
      this.prisma.marketplaceListing.findMany({
        where: { userId, status: { not: MarketplaceListingStatus.REMOVED } },
        skip,
        take: safeLimit,
        include: LISTING_INCLUDE,
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.marketplaceListing.count({
        where: { userId, status: { not: MarketplaceListingStatus.REMOVED } },
      }),
    ]);

    return {
      data: listings.map((l) => enrichListing(l)),
      pagination: {
        currentPage: safePage,
        totalPages: Math.ceil(total / safeLimit),
        totalItems: total,
        itemsPerPage: safeLimit,
      },
    };
  }

  // ─── Save / Bookmark ──────────────────────────────────────────────────────

  async saveListing(userId: number, listingId: number) {
    const listing = await this.prisma.marketplaceListing.findUnique({
      where: { id: listingId },
    });
    if (!listing || listing.status !== MarketplaceListingStatus.ACTIVE) {
      throw new NotFoundException("Listing not found or not active");
    }

    if (listing.userId === userId) {
      throw new BadRequestException("You cannot save your own listing");
    }

    const existing = await this.prisma.marketplaceSavedListing.findUnique({
      where: { userId_listingId: { userId, listingId } },
    });
    if (existing) return { message: "Already saved" };

    await this.prisma.marketplaceSavedListing.create({
      data: { userId, listingId },
    });
    return { success: true, message: "Listing saved" };
  }

  async unsaveListing(userId: number, listingId: number) {
    const record = await this.prisma.marketplaceSavedListing.findUnique({
      where: { userId_listingId: { userId, listingId } },
    });
    if (!record) throw new NotFoundException("Saved listing not found");

    await this.prisma.marketplaceSavedListing.delete({
      where: { userId_listingId: { userId, listingId } },
    });
    return { success: true, message: "Listing unsaved" };
  }

  async getSavedListings(userId: number, page = 1, limit = 20) {
    const {
      page: safePage,
      limit: safeLimit,
      skip,
    } = this.normalizePagination(page, limit);
    const [saved, total] = await Promise.all([
      this.prisma.marketplaceSavedListing.findMany({
        where: { userId },
        skip,
        take: safeLimit,
        include: {
          listing: {
            include: LISTING_INCLUDE,
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.marketplaceSavedListing.count({ where: { userId } }),
    ]);

    return {
      data: saved.map((s) => enrichListing(s.listing)),
      pagination: {
        currentPage: safePage,
        totalPages: Math.ceil(total / safeLimit),
        totalItems: total,
        itemsPerPage: safeLimit,
      },
    };
  }

  // ─── Images ───────────────────────────────────────────────────────────────

  async addImages(
    userId: number,
    listingId: number,
    images: { url: string; isPrimary?: boolean; sortOrder?: number }[],
  ) {
    await this.ensureOwner(userId, listingId);
    return this.prisma.marketplaceImage.createMany({
      data: images.map((img) => ({ listingId, ...img })),
    });
  }

  async deleteImage(userId: number, imageId: number) {
    const image = await this.prisma.marketplaceImage.findUnique({
      where: { id: imageId },
    });
    if (!image) throw new NotFoundException("Image not found");
    await this.ensureOwner(userId, image.listingId);
    return this.prisma.marketplaceImage.delete({ where: { id: imageId } });
  }

  // ─── Admin ────────────────────────────────────────────────────────────────

  async adminRemoveListing(listingId: number) {
    const listing = await this.prisma.marketplaceListing.findUnique({
      where: { id: listingId },
    });
    if (!listing) throw new NotFoundException("Listing not found");

    return this.prisma.marketplaceListing.update({
      where: { id: listingId },
      data: { status: MarketplaceListingStatus.REMOVED },
    });
  }

  async adminGetAllListings(
    query: ListingQueryDto & { status?: MarketplaceListingStatus },
  ) {
    const { page = 1, limit = 20, status, category, search } = query as any;
    const {
      page: safePage,
      limit: safeLimit,
      skip,
    } = this.normalizePagination(page, limit);

    const where: any = {
      ...(status && { status }),
      ...(category && { category }),
      ...(search && {
        OR: [
          { title: { contains: search } },
          { description: { contains: search } },
        ],
      }),
    };

    const [listings, total] = await Promise.all([
      this.prisma.marketplaceListing.findMany({
        where,
        skip,
        take: safeLimit,
        include: LISTING_INCLUDE,
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.marketplaceListing.count({ where }),
    ]);

    return {
      data: listings.map((l) => enrichListing(l)),
      pagination: {
        currentPage: safePage,
        totalPages: Math.ceil(total / safeLimit),
        totalItems: total,
        itemsPerPage: safeLimit,
      },
    };
  }

  // ─── Currency ─────────────────────────────────────────────────────────────

  /**
   * Look up a zipcode in the ZipCode table and return the matching currency.
   * Falls back to USD when the zipcode is not found.
   */
  async getCurrencyByZipcode(zipcode: string): Promise<{
    zipcode: string;
    found: boolean;
    country: string | null;
    currency: { symbol: string; code: string };
  }> {
    const zipData = await this.geoService.getZipCodeCoordinates(zipcode, {
      allowExternalLookup: false,
    });

    if (!zipData) {
      return {
        zipcode,
        found: false,
        country: null,
        currency: DEFAULT_CURRENCY,
      };
    }

    return {
      zipcode,
      found: true,
      country: zipData.country,
      currency: currencyFromCountry(zipData.country),
    };
  }

  async resolveCurrency(params: {
    userId?: number | null;
    addressId?: number;
    zipcode?: string;
    pincode?: string;
    country?: string;
    latitude?: number;
    longitude?: number;
  }) {
    return this.geoService.resolveCurrencyDetails(params);
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────


  private async ensureOwner(userId: number, listingId: number) {
    const listing = await this.prisma.marketplaceListing.findUnique({
      where: { id: listingId },
    });
    if (!listing) throw new NotFoundException("Listing not found");
    if (listing.userId !== userId)
      throw new ForbiddenException("You do not own this listing");
    return listing;
  }

  private async resolveDetailDistance(
    resolvedLoc: ResolvedBrowseLocation,
    targetZipcode: string | null | undefined,
    targetCoords?: { latitude: number; longitude: number } | null,
  ): Promise<number | null> {
    if (
      resolvedLoc.latitude !== null &&
      resolvedLoc.longitude !== null &&
      targetCoords
    ) {
      return this.geoService.calculateDistance(
        resolvedLoc.latitude,
        resolvedLoc.longitude,
        targetCoords.latitude,
        targetCoords.longitude,
      );
    }
    if (resolvedLoc.zipcode && targetZipcode) {
      return this.computeDistance(resolvedLoc.zipcode, targetZipcode);
    }
    return null;
  }

  /**
   * Compute straight-line (Haversine) distance in km between two zipcodes
   * using the ZipCode table. Returns null if either zipcode is not found.
   */
  private async computeDistance(
    fromZipcode: string,
    toZipcode: string,
  ): Promise<number | null> {
    if (!fromZipcode || !toZipcode || fromZipcode === toZipcode) return null;

    const [from, to] = await Promise.all([
      this.geoService.getZipCodeCoordinates(fromZipcode, {
        allowExternalLookup: false,
      }),
      this.geoService.getZipCodeCoordinates(toZipcode, {
        allowExternalLookup: false,
      }),
    ]);

    if (!from || !to) return null;

    return this.geoService.calculateDistance(
      from.latitude,
      from.longitude,
      to.latitude,
      to.longitude,
    );
  }

  private emptyPage(page: number, limit: number) {
    return {
      data: [],
      pagination: {
        currentPage: page,
        totalPages: 0,
        totalItems: 0,
        itemsPerPage: limit,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    };
  }

  private normalizePagination(pageInput: unknown, limitInput: unknown) {
    const defaultPage = 1;
    const defaultLimit = 20;
    const maxLimit = 100;

    const pageNumber = Number(pageInput);
    const limitNumber = Number(limitInput);

    const page =
      Number.isFinite(pageNumber) && pageNumber > 0
        ? Math.floor(pageNumber)
        : defaultPage;
    const limitRaw =
      Number.isFinite(limitNumber) && limitNumber > 0
        ? Math.floor(limitNumber)
        : defaultLimit;
    const limit = Math.min(limitRaw, maxLimit);

    return { page, limit, skip: (page - 1) * limit };
  }
}
