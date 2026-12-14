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
import { MarketplaceListingStatus } from "@prisma/client";

import { ChatService } from "../../chat/chat.service";
import { NotificationsService } from "../../notifications/notifications.service";
import { UserType } from "@prisma/client";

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

/** Map a ZipCode table `country` string to a currency descriptor. */
function currencyFromCountry(country: string | null | undefined): {
  symbol: string;
  code: string;
} {
  if (!country) return DEFAULT_CURRENCY;
  const c = country.trim().toLowerCase();
  if (c === "india" || c === "in") return { symbol: "₹", code: "INR" };
  if (c === "united states" || c === "us" || c === "usa")
    return { symbol: "$", code: "USD" };
  // Extend with more countries here as needed
  return DEFAULT_CURRENCY;
}

/** Attach poster meta (lastWsConnectedAt, totalListingsCount), distance, and currency. */
function enrichListing(
  listing: any,
  distanceKm?: number | null,
  currency?: { symbol: string; code: string },
) {
  const deserialized = deserializeListingArrays(listing);
  const user = deserialized.user ?? {};

  return {
    ...deserialized,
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

  async getOne(listingId: number, queryZipcode?: string) {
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
      page = 1,
      limit = 20,
      sortBy = "newest",
    } = query;
    const {
      page: safePage,
      limit: safeLimit,
      skip,
    } = this.normalizePagination(page, limit);

    // ── Geo setup ──────────────────────────────────────────────────────────────
    // zipcodeFilter: only set when zipcode + radiusKm are both provided
    let zipcodeFilter: string[] | undefined;
    let queryCoords: { lat: number; lon: number } | null = null;

    if (zipcode) {
      const qc = await this.geoService.getZipCodeCoordinates(zipcode, {
        allowExternalLookup: false,
      });
      if (qc) {
        queryCoords = { lat: qc.latitude, lon: qc.longitude };
      }

      // Only apply radius filter when radiusKm is explicitly supplied
      if (radiusKm !== undefined) {
        const nearby = await this.geoService.findNearbyZipCodes(
          zipcode,
          radiusKm,
        );
        zipcodeFilter = nearby.map((z) => z.zipcode);
        if (zipcodeFilter.length === 0)
          return this.emptyPage(safePage, safeLimit);
      }
    }

    // ── DB-level sort (price / newest) ─────────────────────────────────────────
    // distance_asc is handled in-memory after fetching
    let dbOrderBy: any = { createdAt: "desc" }; // default: newest
    if (sortBy === "price_asc") dbOrderBy = { price: "asc" };
    else if (sortBy === "price_desc") dbOrderBy = { price: "desc" };

    // ── Where clause ──────────────────────────────────────────────────────────
    const where: any = {
      status: MarketplaceListingStatus.ACTIVE,
      ...(category && { category }),
      ...(condition && { condition }),
      ...(zipcodeFilter && { zipcode: { in: zipcodeFilter } }),
      ...(query.isFeatured !== undefined && { isFeatured: query.isFeatured }),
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

    // ── Fetch from DB ─────────────────────────────────────────────────────────
    // For distance_asc we must fetch ALL matching rows first, sort in-memory,
    // then paginate manually.
    const isDistanceSort = sortBy === "distance_asc";

    let listings: any[];
    let total: number;

    if (isDistanceSort && queryCoords) {
      // Fetch all (no skip/take) so we can sort by distance then paginate
      [listings, total] = await Promise.all([
        this.prisma.marketplaceListing.findMany({
          where,
          include: LISTING_INCLUDE,
          orderBy: { createdAt: "desc" }, // secondary stable sort
        }),
        this.prisma.marketplaceListing.count({ where }),
      ]);
    } else {
      [listings, total] = await Promise.all([
        this.prisma.marketplaceListing.findMany({
          where,
          skip,
          take: safeLimit,
          include: LISTING_INCLUDE,
          orderBy: dbOrderBy,
        }),
        this.prisma.marketplaceListing.count({ where }),
      ]);
    }

    // ── Fetch necessary zipcodes for the retrieved listings ───────────────────
    const zipDataMap = new Map<string, { lat: number; lon: number; country: string }>();
    const uniqueZips = Array.from(new Set(listings.map(l => l.zipcode).filter(Boolean))) as string[];
    
    if (uniqueZips.length > 0) {
      const zips = await this.prisma.zipCode.findMany({
        where: { zipcode: { in: uniqueZips } },
        select: { zipcode: true, latitude: true, longitude: true, country: true },
      });
      for (const z of zips) {
        zipDataMap.set(z.zipcode, {
          lat: z.latitude,
          lon: z.longitude,
          country: z.country,
        });
      }
    }

    // ── Attach distance, currency & deserialize array fields ─────────────────
    let enriched = listings.map((listing) => {
      let distanceKm: number | null = null;
      if (queryCoords && listing.zipcode) {
        const data = zipDataMap.get(listing.zipcode);
        if (data) {
          distanceKm = this.geoService.calculateDistance(
            queryCoords.lat,
            queryCoords.lon,
            data.lat,
            data.lon,
          );
        }
      }
      const zipData = zipDataMap.get(listing.zipcode ?? "");
      const currency = currencyFromCountry(zipData?.country);
      return enrichListing(listing, distanceKm, currency);
    });

    // ── In-memory distance sort + paginate ────────────────────────────────────
    if (isDistanceSort && queryCoords) {
      enriched.sort((a, b) => {
        const da = a.distanceKm ?? Infinity;
        const db = b.distanceKm ?? Infinity;
        return da - db;
      });
      enriched = enriched.slice(skip, skip + safeLimit);
    }

    return {
      data: enriched,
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
