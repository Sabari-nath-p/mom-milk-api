import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { GeolocationService } from "../../requests/services/geolocation.service";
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
  Prisma,
  ProductApprovalStatus,
  UserType,
  VendorApprovalStatus,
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

const DEFAULT_CURRENCY = { symbol: "$", code: "USD" };

/** Map a ZipCode table `country` or ISO country code string to a currency descriptor. */
function currencyFromCountry(country: string | null | undefined): {
  symbol: string;
  code: string;
} {
  if (!country) return DEFAULT_CURRENCY;
  const c = country.trim().toLowerCase();
  if (c === "india" || c === "in" || c === "ind") return { symbol: "₹", code: "INR" };
  if (c === "united states" || c === "united states of america" || c === "us" || c === "usa")
    return { symbol: "$", code: "USD" };
  if (c === "united arab emirates" || c === "uae" || c === "ae")
    return { symbol: "AED", code: "AED" };
  if (c === "united kingdom" || c === "uk" || c === "gb" || c === "great britain")
    return { symbol: "£", code: "GBP" };
  if (c === "canada" || c === "ca") return { symbol: "CA$", code: "CAD" };
  if (c === "australia" || c === "au") return { symbol: "A$", code: "AUD" };
  return DEFAULT_CURRENCY;
}

function resolveCountryCodeFromZipData(zipData?: {
  country?: string | null;
  countryCode?: string | null;
}): string | null {
  if (!zipData) return null;
  if (zipData.countryCode) return zipData.countryCode.trim().toUpperCase();
  const c = (zipData.country ?? "").trim().toLowerCase();
  if (c === "india" || c === "in" || c === "ind") return "IN";
  if (c === "united states" || c === "united states of america" || c === "us" || c === "usa")
    return "US";
  if (c === "united arab emirates" || c === "uae" || c === "ae") return "AE";
  if (c === "united kingdom" || c === "uk" || c === "gb" || c === "great britain")
    return "GB";
  if (c === "canada" || c === "ca") return "CA";
  if (c === "australia" || c === "au") return "AU";
  return null;
}

function resolveEcomProductCategory(rawCategory: any): string | null {
  if (typeof rawCategory === "string") {
    const trimmed = rawCategory.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (
    rawCategory &&
    typeof rawCategory === "object" &&
    typeof rawCategory.name === "string"
  ) {
    const trimmed = rawCategory.name.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function productMatchesMarketplaceCategory(
  productCategoryName: string | null | undefined,
  requestedCategory: string,
): boolean {
  const normName = (productCategoryName ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
  const normReq = requestedCategory
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

  if (!normReq) return true;
  if (normReq === MarketplaceCategory.OTHER) {
    return !normName || normName.includes("OTHER");
  }
  if (!normName) return false;

  if (
    normName === normReq ||
    normName.includes(normReq) ||
    normReq.includes(normName)
  ) {
    return true;
  }

  const enumKey = requestedCategory.trim().toUpperCase() as MarketplaceCategory;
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

  return (keywordMap[enumKey] ?? []).some((kw) => normName.includes(kw));
}

/** Attach poster meta (lastWsConnectedAt, totalListingsCount), isFromVendor, distance, and currency. */
function enrichListing(
  listing: any,
  distanceKm?: number | null,
  currency?: { symbol: string; code: string },
) {
  const deserialized = deserializeListingArrays(listing);
  const user = deserialized.user ?? {};

  return {
    ...deserialized,
    isFromVendor: false,
    user: {
      ...user,
      totalListingsCount: user._count?.marketplaceListings ?? null,
      _count: undefined,
    },
    // Always include distanceKm; null when no zipcode was queried or coords not found
    distanceKm: distanceKm !== undefined ? distanceKm : null,
    // Currency based on listing's zipcode country; defaults to USD
    currency: currency ?? DEFAULT_CURRENCY,
  };
}

/** Map an applicable EcomProduct to the marketplace listing item structure with isFromVendor = true. */
function mapVendorProductToListing(
  product: any,
  options: {
    distanceKm?: number | null;
    currency?: { symbol: string; code: string };
    price: number;
    placeName?: string | null;
  },
) {
  const vendor = product.vendor ?? {};
  const availableStock = product.hasVariants
    ? (product.variants ?? []).reduce(
        (sum: number, v: any) => sum + (v.stock ?? 0),
        0,
      )
    : (product.stock ?? 0);

  const resolvedCategory = resolveEcomProductCategory(product.category);

  return {
    id: product.id,
    productId: product.id,
    vendorId: product.vendorId,
    userId: vendor.userId ?? vendor.user?.id ?? null,
    isFromVendor: true,
    title: product.name,
    description: product.description ?? null,
    price: options.price,
    quantity: null,
    stock: availableStock,
    hasVariants: Boolean(product.hasVariants),
    category: resolvedCategory ?? MarketplaceCategory.OTHER,
    ecomCategory: resolvedCategory,
    condition: MarketplaceCondition.NEW,
    zipcode: product.zipcode,
    placeName: options.placeName ?? vendor.cityName ?? product.zipcode,
    originPrice: null,
    purchasedOn: null,
    brand: product.brand ?? null,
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
      storeName: vendor.storeName,
      logoUrl: vendor.logoUrl ?? null,
      zipcode: vendor.zipcode ?? product.zipcode,
      primaryCountryCode: vendor.primaryCountryCode ?? null,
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

  async create(userId: number, dto: CreateListingDto) {
    const { images, materials, colors, boxContains, ...listingData } = dto;
    const normalizedImages = this.normalizeImagesInput(images);

    // Auto-resolve placeName from ZipCode table if not provided
    let placeName = dto.placeName;
    if (!placeName && dto.zipcode) {
      const zipData = await this.geoService.getZipCodeCoordinates(dto.zipcode);
      placeName = zipData?.placeName ?? dto.zipcode;
    }

    if (listingData.isDonation) {
      listingData.price = 0;
    }

    const raw = await this.prisma.marketplaceListing.create({
      data: {
        userId,
        ...listingData,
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

    return enrichListing(raw);
  }

  async update(userId: number, listingId: number, dto: UpdateListingDto) {
    const listing = await this.ensureOwner(userId, listingId);

    if (listing.status === MarketplaceListingStatus.REMOVED) {
      throw new BadRequestException("Removed listings cannot be edited");
    }

    if (listing.status === MarketplaceListingStatus.SOLD) {
      throw new BadRequestException("Sold listings cannot be edited");
    }

    const { images, materials, colors, boxContains, ...listingData } = dto;
    const normalizedImages = this.normalizeImagesInput(images);

    // Auto-resolve placeName if zipcode is updated and placeName not provided
    let resolvedPlaceName: string | undefined;
    if (!dto.placeName && dto.zipcode) {
      const zipData = await this.geoService.getZipCodeCoordinates(dto.zipcode);
      resolvedPlaceName = zipData?.placeName ?? dto.zipcode;
    }

    // Determine final isDonation status to enforce price rules
    const finalIsDonation = listingData.isDonation !== undefined ? listingData.isDonation : listing.isDonation;
    if (finalIsDonation) {
      listingData.price = 0;
    }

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
    return enrichListing(raw);
  }

  async delete(userId: number, listingId: number) {
    await this.ensureOwner(userId, listingId);
    return this.prisma.marketplaceListing.delete({ where: { id: listingId } });
  }

  async getVendorProductDetail(
    productId: number,
    options?: {
      zipcode?: string;
      country?: string;
    },
  ) {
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
            cityName: true,
            regionCode: true,
            primaryCountryCode: true,
            isVerified: true,
            isActive: true,
            approvalStatus: true,
            user: {
              select: {
                id: true,
                name: true,
                lastWsConnectedAt: true,
              },
            },
            markets: {
              where: { isActive: true },
              select: {
                id: true,
                countryCode: true,
                isActive: true,
              },
            },
          },
        },
        markets: {
          where: { isActive: true },
          include: { country: true },
          orderBy: { countryCode: "asc" },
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

    if (
      !product ||
      !product.isActive ||
      String(product.approvalStatus ?? "APPROVED") !== "APPROVED" ||
      !product.vendor ||
      !product.vendor.isActive ||
      String(product.vendor.approvalStatus ?? "APPROVED") !== "APPROVED"
    ) {
      throw new NotFoundException("Vendor product not found");
    }

    const queryZipcode = options?.zipcode?.trim() || undefined;
    const requestedCountry = options?.country?.trim().toUpperCase() || undefined;
    const productZipcode = product.zipcode ?? product.vendor.zipcode ?? null;

    let distanceKm: number | null = null;
    if (queryZipcode && productZipcode) {
      distanceKm = await this.computeDistance(queryZipcode, productZipcode);
    }

    const zipData = productZipcode
      ? await this.geoService.getZipCodeCoordinates(productZipcode, {
          allowExternalLookup: false,
        })
      : null;

    const placeName =
      zipData?.placeName ||
      [product.vendor.cityName, product.vendor.regionCode]
        .filter(Boolean)
        .join(", ") ||
      null;

    const activeVariants = (product.variants ?? []).map((v: any) => ({
      ...v,
      price: Number(v.price),
      stock: v.stock ?? 0,
      images: v.images ?? [],
    }));

    const totalStock = product.hasVariants
      ? activeVariants.reduce((sum: number, v: any) => sum + (v.stock ?? 0), 0)
      : product.stock ?? 0;

    const hasAvailableStock = product.hasVariants
      ? activeVariants.some((v: any) => (v.stock ?? 0) > 0)
      : (product.stock ?? 0) > 0;

    const activeMarkets = product.markets ?? [];
    const baseCountryHint =
      requestedCountry ??
      zipData?.countryCode ??
      zipData?.country ??
      product.vendor.primaryCountryCode ??
      product.originCountryCode ??
      null;

    let resolvedPrice = Number(product.basePrice);
    let resolvedCurrency = currencyFromCountry(baseCountryHint);
    let marketAvailability: Record<string, any> | null = null;

    if (requestedCountry) {
      const hasCountryModel = Boolean(this.prisma.country?.findUnique);
      const countryRecord = hasCountryModel
        ? await this.prisma.country.findUnique({
            where: { code: requestedCountry },
          })
        : null;

      if (hasCountryModel && (!countryRecord || !countryRecord.isActive)) {
        marketAvailability = {
          available: false,
          reason: "INVALID_COUNTRY",
          message: `Country '${requestedCountry}' is not supported or is inactive`,
          countryCode: requestedCountry,
        };
      } else {
        const vendorMarkets = product.vendor.markets ?? [];
        const vendorSellsInCountry =
          vendorMarkets.length === 0 ||
          vendorMarkets.some(
            (m: any) =>
              m.countryCode?.trim().toUpperCase() === requestedCountry &&
              m.isActive,
          );

        const matchedMarket = activeMarkets.find(
          (m: any) =>
            m.countryCode?.trim().toUpperCase() === requestedCountry &&
            m.isActive &&
            m.isAvailable,
        );

        if (!vendorSellsInCountry) {
          marketAvailability = {
            available: false,
            reason: "VENDOR_MARKET_INACTIVE",
            message: `Vendor does not actively sell in ${requestedCountry}`,
            countryCode: requestedCountry,
          };
        } else if (!matchedMarket) {
          marketAvailability = {
            available: false,
            reason: "MARKET_NOT_AVAILABLE",
            message: `Product is not available in ${requestedCountry}`,
            countryCode: requestedCountry,
          };
        } else if (
          matchedMarket.approvalStatus &&
          String(matchedMarket.approvalStatus) !== "APPROVED"
        ) {
          marketAvailability = {
            available: false,
            reason: "MARKET_UNAPPROVED",
            message: `Product market listing in ${requestedCountry} is ${matchedMarket.approvalStatus}`,
            countryCode: requestedCountry,
          };
        } else {
          resolvedPrice = Number(matchedMarket.price);
          resolvedCurrency = {
            symbol:
              matchedMarket.country?.currencySymbol ??
              countryRecord?.currencySymbol ??
              currencyFromCountry(requestedCountry).symbol,
            code:
              matchedMarket.currency ??
              matchedMarket.country?.currencyCode ??
              countryRecord?.currencyCode ??
              currencyFromCountry(requestedCountry).code,
          };

          marketAvailability = hasAvailableStock
            ? {
                available: true,
                reason: "AVAILABLE",
                message: "Product is available in selected country",
                countryCode: requestedCountry,
                availableStock: totalStock,
                marketPrice: resolvedPrice.toFixed(2),
                marketPriceNumber: resolvedPrice,
                currency: resolvedCurrency.code,
              }
            : {
                available: false,
                reason: "OUT_OF_STOCK",
                message: "Product is out of stock",
                countryCode: requestedCountry,
                availableStock: 0,
                marketPrice: resolvedPrice.toFixed(2),
                marketPriceNumber: resolvedPrice,
                currency: resolvedCurrency.code,
              };
        }
      }
    } else if (baseCountryHint) {
      const normalizedHint = baseCountryHint.trim().toUpperCase();
      const matchedLocalMarket = activeMarkets.find(
        (m: any) =>
          m.countryCode?.trim().toUpperCase() === normalizedHint &&
          m.isActive &&
          m.isAvailable &&
          (!m.approvalStatus || String(m.approvalStatus) === "APPROVED"),
      );
      if (matchedLocalMarket) {
        resolvedPrice = Number(matchedLocalMarket.price);
        resolvedCurrency = {
          symbol:
            matchedLocalMarket.country?.currencySymbol ??
            resolvedCurrency.symbol,
          code:
            matchedLocalMarket.currency ??
            matchedLocalMarket.country?.currencyCode ??
            resolvedCurrency.code,
        };
      }
    }

    if (this.prisma.ecomProduct?.update) {
      this.prisma.ecomProduct
        .update({
          where: { id: product.id },
          data: { views: { increment: 1 } },
        })
        .catch(() => undefined);
    }

    const baseMapped = mapVendorProductToListing(product, {
      distanceKm,
      currency: resolvedCurrency,
      price: resolvedPrice,
      placeName,
    });

    const sanitizedVendor = {
      id: product.vendor.id,
      userId: product.vendor.userId,
      storeName: product.vendor.storeName,
      logoUrl: product.vendor.logoUrl ?? null,
      zipcode: product.vendor.zipcode ?? null,
      cityName: product.vendor.cityName ?? null,
      regionCode: product.vendor.regionCode ?? null,
      primaryCountryCode: product.vendor.primaryCountryCode ?? null,
      isVerified: Boolean(product.vendor.isVerified),
      user: product.vendor.user ?? null,
    };

    return {
      ...baseMapped,
      isFromVendor: true,
      name: product.name,
      displayPrice: resolvedPrice,
      basePrice: Number(product.basePrice),
      stock: totalStock,
      sku: product.sku ?? null,
      tags: product.tags ?? null,
      originCountryCode: product.originCountryCode ?? null,
      averageRating:
        product.averageRating !== undefined && product.averageRating !== null
          ? Number(product.averageRating)
          : 0,
      totalReviews: product.totalReviews ?? 0,
      views: product.views ?? 0,
      impressions: product.impressions ?? 0,
      variants: activeVariants,
      markets: activeMarkets.map((m: any) => ({
        ...m,
        price: Number(m.price),
      })),
      reviews: product.reviews ?? [],
      vendor: sanitizedVendor,
      marketAvailability,
    };
  }

  async getOne(
    listingId: number,
    optionsOrZipcode?:
      | string
      | {
          zipcode?: string;
          country?: string;
          isFromVendor?: boolean;
        },
  ) {
    const options =
      typeof optionsOrZipcode === "string"
        ? { zipcode: optionsOrZipcode }
        : (optionsOrZipcode ?? {});

    if (options.isFromVendor === true) {
      return this.getVendorProductDetail(listingId, {
        zipcode: options.zipcode,
        country: options.country,
      });
    }

    const queryZipcode = options.zipcode;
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

    // Compute straight-line distance if a query zipcode is provided
    let distanceKm: number | null = null;
    if (queryZipcode && listing.zipcode) {
      distanceKm = await this.computeDistance(queryZipcode, listing.zipcode);
    }

    // Resolve currency from listing's zipcode country
    const zipData = await this.geoService.getZipCodeCoordinates(
      listing.zipcode,
      { allowExternalLookup: false },
    );
    const currency = currencyFromCountry(zipData?.country);

    return enrichListing(listing, distanceKm, currency);
  }

  async browse(query: ListingQueryDto) {
    const {
      search,
      category,
      condition,
      zipcode,
      radiusKm,
      minPrice,
      maxPrice,
      isFeatured,
      isFromVendor,
      country,
      page = 1,
      limit = 20,
      sortBy = "newest",
    } = query;
    const {
      page: safePage,
      limit: safeLimit,
      skip,
    } = this.normalizePagination(page, limit);

    const rawCountry = country?.trim() || undefined;
    let countryCode = rawCountry
      ? (resolveCountryCodeFromZipData({ country: rawCountry }) ??
        rawCountry.toUpperCase())
      : undefined;
    let countryRecord: {
      code: string;
      currencyCode: string;
      currencySymbol: string;
      isActive: boolean;
    } | null = null;
    if (countryCode && (this.prisma as any).country?.findUnique) {
      countryRecord = await this.prisma.country.findUnique({
        where: { code: countryCode },
        select: {
          code: true,
          currencyCode: true,
          currencySymbol: true,
          isActive: true,
        },
      });
      if (!countryRecord && (this.prisma as any).country?.findFirst) {
        countryRecord = await this.prisma.country.findFirst({
          where: { name: rawCountry },
          select: {
            code: true,
            currencyCode: true,
            currencySymbol: true,
            isActive: true,
          },
        });
      }
      if (countryRecord) {
        countryCode = countryRecord.code.trim().toUpperCase();
        if (!countryRecord.isActive) {
          return this.emptyPage(safePage, safeLimit);
        }
      } else {
        const hasCountries = (this.prisma as any).country?.count
          ? (await this.prisma.country.count()) > 0
          : true;
        if (hasCountries) {
          return this.emptyPage(safePage, safeLimit);
        }
      }
    }

    // ── Geo setup ──────────────────────────────────────────────────────────────
    // zipcodeFilter: applies to local P2P listings when zipcode + radiusKm are provided;
    // e-commerce vendor stores fulfill across their market country as well as local zipcodes.
    let zipcodeFilter: string[] | undefined;
    let queryCoords: { lat: number; lon: number } | null = null;
    let queryZipCountryCode: string | null = null;

    if (zipcode) {
      const qc = await this.geoService.getZipCodeCoordinates(zipcode, {
        allowExternalLookup: false,
      });
      if (qc) {
        queryCoords = { lat: qc.latitude, lon: qc.longitude };
        queryZipCountryCode = resolveCountryCodeFromZipData(qc);
      }

      // Only apply radius filter when radiusKm is explicitly supplied
      if (radiusKm !== undefined) {
        const nearby = await this.geoService.findNearbyZipCodes(
          zipcode,
          radiusKm,
        );
        zipcodeFilter = nearby.map((z) => z.zipcode);
      }
    }

    const effectiveCountryCode = countryCode ?? queryZipCountryCode ?? undefined;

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
    const trimmedCategory = category?.trim() || undefined;
    const matchedEnumCategory = trimmedCategory
      ? (Object.values(MarketplaceCategory).find(
          (val) => val.toUpperCase() === trimmedCategory.toUpperCase(),
        ) as MarketplaceCategory | undefined)
      : undefined;

    const p2pEmptyFromRadius =
      zipcodeFilter !== undefined && zipcodeFilter.length === 0;
    const includeP2P =
      isFromVendor !== true &&
      !p2pEmptyFromRadius &&
      (!trimmedCategory || Boolean(matchedEnumCategory));
    const includeVendorProducts =
      isFromVendor !== false &&
      isFeatured !== true &&
      (!condition || condition === MarketplaceCondition.NEW);

    const p2pWhere: any = {
      status: MarketplaceListingStatus.ACTIVE,
      ...(matchedEnumCategory && { category: matchedEnumCategory }),
      ...(condition && { condition }),
      ...(zipcodeFilter &&
        zipcodeFilter.length > 0 && { zipcode: { in: zipcodeFilter } }),
      ...(isFeatured !== undefined && { isFeatured }),
      ...(minPrice !== undefined || maxPrice !== undefined
        ? {
            price: {
              ...(minPrice !== undefined && { gte: minPrice }),
              ...(maxPrice !== undefined && { lte: maxPrice }),
            },
          }
        : {}),
      ...(search && {
        OR: [
          { title: { contains: search } },
          { description: { contains: search } },
        ],
      }),
    };

    const priceRangeFilter =
      minPrice !== undefined || maxPrice !== undefined
        ? {
            ...(minPrice !== undefined && { gte: minPrice }),
            ...(maxPrice !== undefined && { lte: maxPrice }),
          }
        : undefined;

    const vendorWhere: any = {
      isActive: true,
      approvalStatus: ProductApprovalStatus.APPROVED,
      vendor: {
        isActive: true,
        approvalStatus: VendorApprovalStatus.APPROVED,
      },
      ...(effectiveCountryCode
        ? {
            OR: [
              {
                markets: {
                  some: {
                    countryCode: effectiveCountryCode,
                    isActive: true,
                    isAvailable: true,
                    approvalStatus: ProductApprovalStatus.APPROVED,
                    ...(priceRangeFilter && { price: priceRangeFilter }),
                  },
                },
              },
              {
                markets: { none: {} },
                ...(priceRangeFilter && { basePrice: priceRangeFilter }),
              },
            ],
          }
        : priceRangeFilter
          ? { basePrice: priceRangeFilter }
          : {}),
      ...(search && {
        OR: [
          { name: { contains: search } },
          { description: { contains: search } },
          { category: { contains: search } },
          { tags: { contains: search } },
          { brand: { contains: search } },
          { vendor: { storeName: { contains: search } } },
        ],
      }),
    };

    const needsInMemoryFiltering =
      Boolean(isDistanceSort && queryCoords) ||
      Boolean(trimmedCategory && includeVendorProducts) ||
      Boolean(effectiveCountryCode);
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
                    cityName: true,
                    primaryCountryCode: true,
                    isVerified: true,
                    user: {
                      select: { id: true, name: true, lastWsConnectedAt: true },
                    },
                    markets: { where: { isActive: true } },
                  },
                },
                markets: {
                  where: { isActive: true, isAvailable: true },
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
          trimmedCategory &&
          !productMatchesMarketplaceCategory(
            resolveEcomProductCategory(product.category),
            trimmedCategory,
          )
        ) {
          return false;
        }
        if (countryCode) {
          const vendorMarkets = product.vendor?.markets ?? [];
          if (
            vendorMarkets.length > 0 &&
            !vendorMarkets.some(
              (m: any) =>
                m.countryCode?.toUpperCase() === countryCode && m.isActive,
            )
          ) {
            return false;
          }
          const availStock = product.hasVariants
            ? (product.variants ?? []).reduce(
                (s: number, v: any) => s + (v.stock ?? 0),
                0,
              )
            : (product.stock ?? 0);
          if (availStock <= 0) return false;
        }
        return true;
      },
    );

    // ── Fetch necessary zipcodes across BOTH P2P listings and vendor products ─
    const zipDataMap = new Map<
      string,
      {
        lat: number;
        lon: number;
        country: string;
        countryCode?: string | null;
        placeName?: string;
      }
    >();
    const uniqueZips = Array.from(
      new Set(
        [
          ...p2pListings.map((l) => l.zipcode),
          ...applicableVendorProducts.map((p) => p.zipcode),
        ].filter(Boolean),
      ),
    ) as string[];

    if (uniqueZips.length > 0) {
      const zips = await this.prisma.zipCode.findMany({
        where: { zipcode: { in: uniqueZips } },
        select: {
          zipcode: true,
          latitude: true,
          longitude: true,
          country: true,
          countryCode: true,
          placeName: true,
        },
      });
      for (const z of zips) {
        zipDataMap.set(z.zipcode, {
          lat: z.latitude,
          lon: z.longitude,
          country: z.country,
          countryCode: z.countryCode,
          placeName: z.placeName,
        });
      }
    }

    const zipcodeSet =
      zipcodeFilter && zipcodeFilter.length > 0 ? new Set(zipcodeFilter) : null;

    const filteredVendorProducts = effectiveCountryCode
      ? applicableVendorProducts.filter((product) => {
          if (zipcodeSet && product.zipcode && zipcodeSet.has(product.zipcode)) {
            return true;
          }
          const vendorMarkets = product.vendor?.markets ?? [];
          if (
            vendorMarkets.length > 0 &&
            !vendorMarkets.some(
              (m: any) =>
                m.countryCode?.toUpperCase() === effectiveCountryCode &&
                m.isActive,
            )
          ) {
            return false;
          }
          const hasProductMarkets = (product.markets ?? []).length > 0;
          if (hasProductMarkets) {
            return (product.markets ?? []).some(
              (m: any) =>
                m.countryCode?.toUpperCase() === effectiveCountryCode &&
                m.isActive &&
                m.isAvailable &&
                (!m.approvalStatus ||
                  String(m.approvalStatus) === "APPROVED"),
            );
          }
          const zd = zipDataMap.get(product.zipcode ?? "");
          const fallbackCountry =
            product.originCountryCode?.trim().toUpperCase() ||
            product.vendor?.primaryCountryCode?.trim().toUpperCase() ||
            resolveCountryCodeFromZipData(zd);
          return fallbackCountry === effectiveCountryCode;
        })
      : applicableVendorProducts;

    const filteredP2PListings = countryCode
      ? p2pListings.filter((l) => {
          const zd = zipDataMap.get(l.zipcode ?? "");
          return resolveCountryCodeFromZipData(zd) === countryCode;
        })
      : p2pListings;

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

    const enrichedP2P = filteredP2PListings.map((listing) => {
      const distanceKm = computeDist(listing.zipcode);
      const zipData = zipDataMap.get(listing.zipcode ?? "");
      const currency = currencyFromCountry(
        zipData?.countryCode ?? zipData?.country,
      );
      return enrichListing(listing, distanceKm, currency);
    });

    const priceLookupCountry = effectiveCountryCode ?? countryCode;
    const enrichedVendors = filteredVendorProducts.map((product) => {
      const distanceKm = computeDist(product.zipcode);
      const zipData = zipDataMap.get(product.zipcode ?? "");
      const market = priceLookupCountry
        ? (product.markets ?? []).find(
            (m: any) =>
              m.countryCode?.toUpperCase() === priceLookupCountry &&
              m.isActive &&
              m.isAvailable,
          )
        : undefined;

      const resolvedPrice = market
        ? Number(
            (market.price instanceof Prisma.Decimal
              ? market.price
              : new Prisma.Decimal(String(market.price))
            ).toFixed(2),
          )
        : product.basePrice;

      const currency = market
        ? countryRecord && countryRecord.code === priceLookupCountry
          ? {
              symbol: countryRecord.currencySymbol,
              code: market.currency || countryRecord.currencyCode,
            }
          : currencyFromCountry(priceLookupCountry)
        : currencyFromCountry(
            product.originCountryCode ??
              product.vendor?.primaryCountryCode ??
              zipData?.countryCode ??
              zipData?.country,
          );

      return mapVendorProductToListing(product, {
        distanceKm,
        currency,
        price: resolvedPrice,
        placeName:
          zipData?.placeName ?? product.vendor?.cityName ?? product.zipcode,
      });
    });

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
    } else if (enrichedP2P.length > 0 && enrichedVendors.length > 0) {
      // Interleave newest P2P listings and vendor products deterministically so
      // both sources appear together on unified marketplace pages without duplicates.
      const sortedP2P = [...enrichedP2P].sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
      const sortedVendors = [...enrichedVendors].sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
      merged = [];
      const maxLen = Math.max(sortedP2P.length, sortedVendors.length);
      for (let i = 0; i < maxLen; i++) {
        if (i < sortedP2P.length) merged.push(sortedP2P[i]);
        if (i < sortedVendors.length) merged.push(sortedVendors[i]);
      }
    } else {
      merged = [...enrichedP2P, ...enrichedVendors].sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    }

    const total = needsInMemoryFiltering
      ? merged.length
      : p2pCount + vendorCount;
    const pageItems = merged.slice(skip, skip + safeLimit);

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

    return this.prisma.marketplaceListing.update({
      where: { id: listingId },
      data: { status: dto.status },
      include: LISTING_INCLUDE,
    });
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
