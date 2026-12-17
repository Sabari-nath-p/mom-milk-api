import { NotFoundException, ValidationPipe } from "@nestjs/common";
import { MarketplaceService } from "./marketplace.service";
import { MarketplaceController } from "../controllers/marketplace.controller";
import { ListingQueryDto } from "../dto/listing.dto";

const flushPromises = () => new Promise((resolve) => setImmediate(resolve));

describe("MarketplaceService & MarketplaceController - Vendor Product Details", () => {
  let service: MarketplaceService;
  let controller: MarketplaceController;
  let prisma: any;
  let geoService: any;
  let chatService: any;
  let notificationsService: any;

  const baseVendorProduct = {
    id: 42,
    vendorId: 7,
    category: "FEEDING",
    originCountryCode: "IN",
    name: "Hospital Grade Breast Pump",
    description: "Whisper quiet dual pump",
    brand: "MomCare",
    sku: "MC-BP-01",
    basePrice: "4500.00",
    stock: 0,
    hasVariants: true,
    isActive: true,
    approvalStatus: "APPROVED",
    zipcode: "600001",
    tags: "pump,electric",
    averageRating: "4.8",
    totalReviews: 2,
    impressions: 120,
    views: 30,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-10T00:00:00Z"),
    vendor: {
      id: 7,
      userId: 70,
      storeName: "MomCare Official",
      logoUrl: "https://cdn.example.com/logo.png",
      zipcode: "600001",
      cityName: "Chennai",
      regionCode: "TN",
      primaryCountryCode: "IN",
      isVerified: true,
      isActive: true,
      approvalStatus: "APPROVED",
      user: {
        id: 70,
        name: "MomCare Store",
        lastWsConnectedAt: null,
      },
      markets: [
        { id: 1, countryCode: "IN", isActive: true },
        { id: 2, countryCode: "US", isActive: true },
      ],
    },
    markets: [
      {
        id: 10,
        productId: 42,
        countryCode: "IN",
        price: "4200.00",
        currency: "INR",
        isActive: true,
        isAvailable: true,
        approvalStatus: "APPROVED",
        country: {
          code: "IN",
          name: "India",
          currencyCode: "INR",
          currencySymbol: "₹",
          isActive: true,
        },
      },
      {
        id: 11,
        productId: 42,
        countryCode: "US",
        price: "59.99",
        currency: "USD",
        isActive: true,
        isAvailable: true,
        approvalStatus: "APPROVED",
        country: {
          code: "US",
          name: "United States",
          currencyCode: "USD",
          currencySymbol: "$",
          isActive: true,
        },
      },
    ],
    images: [
      {
        id: 101,
        productId: 42,
        variantId: null,
        url: "https://cdn.example.com/pump-main.jpg",
        altText: "Main pump",
        isPrimary: true,
        sortOrder: 0,
      },
    ],
    variants: [
      {
        id: 201,
        productId: 42,
        name: "24mm Flange",
        price: "4200.00",
        stock: 5,
        isActive: true,
        images: [
          {
            id: 102,
            productId: 42,
            variantId: 201,
            url: "https://cdn.example.com/pump-24mm.jpg",
            altText: "24mm",
            isPrimary: true,
            sortOrder: 0,
          },
        ],
      },
      {
        id: 202,
        productId: 42,
        name: "27mm Flange",
        price: "4300.00",
        stock: 3,
        isActive: true,
        images: [],
      },
    ],
    reviews: [
      {
        id: 301,
        rating: 5,
        title: "Works great",
        body: "Very comfortable",
        isVerifiedPurchase: true,
        isHidden: false,
        user: { id: 90, name: "Anita" },
        replies: [],
      },
    ],
    _count: { reviews: 2 },
  };

  beforeEach(() => {
    prisma = {
      ecomProduct: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn().mockResolvedValue({}),
      },
      marketplaceListing: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      zipCode: {
        findMany: jest.fn().mockResolvedValue([
          {
            zipcode: "600001",
            latitude: 13.0827,
            longitude: 80.2707,
            country: "India",
            countryCode: "IN",
            placeName: "Chennai, TN",
          },
        ]),
      },
      country: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
    };

    geoService = {
      getZipCodeCoordinates: jest.fn().mockImplementation(async (zip: string) => {
        if (zip === "600001") {
          return {
            latitude: 13.0827,
            longitude: 80.2707,
            placeName: "Chennai, TN",
            country: "India",
            countryCode: "IN",
          };
        }
        return {
          latitude: 13.09,
          longitude: 80.28,
          placeName: "Anna Nagar, Chennai",
          country: "India",
          countryCode: "IN",
        };
      }),
      calculateDistance: jest.fn().mockReturnValue(4.25),
    };

    chatService = {};
    notificationsService = {};

    service = new MarketplaceService(
      prisma,
      geoService,
      chatService,
      notificationsService,
    );
    controller = new MarketplaceController(service);
  });

  it("returns full vendor product details with variants, images, reviews, distance, currency, and increments views", async () => {
    prisma.ecomProduct.findUnique.mockResolvedValue(baseVendorProduct);

    const result = await service.getVendorProductDetail(42, {
      zipcode: "600002",
    });
    await flushPromises();

    expect(result.isFromVendor).toBe(true);
    expect(result.id).toBe(42);
    expect(result.productId).toBe(42);
    expect(result.name).toBe("Hospital Grade Breast Pump");
    expect(result.title).toBe("Hospital Grade Breast Pump");
    expect(result.price).toBe(4200);
    expect(result.displayPrice).toBe(4200);
    expect(result.basePrice).toBe(4500);
    expect(result.stock).toBe(8);
    expect(result.hasVariants).toBe(true);
    expect(result.category).toBe("FEEDING");
    expect(result.sku).toBe("MC-BP-01");
    expect(result.currency).toEqual({ symbol: "₹", code: "INR" });
    expect(result.distanceKm).toBe(4.25);
    expect(result.placeName).toBe("Chennai, TN");
    expect(result.variants).toHaveLength(2);
    expect(result.variants[0].price).toBe(4200);
    expect(result.variants[0].images).toHaveLength(1);
    expect(result.reviews).toHaveLength(1);
    expect((result.vendor as any).description).toBeUndefined();
    expect(prisma.ecomProduct.update).toHaveBeenCalledWith({
      where: { id: 42 },
      data: { views: { increment: 1 } },
    });
  });

  it("resolves country-specific price, currency, and marketAvailability when country is provided", async () => {
    prisma.ecomProduct.findUnique.mockResolvedValue(baseVendorProduct);
    prisma.country.findUnique.mockResolvedValue({
      code: "US",
      name: "United States",
      currencyCode: "USD",
      currencySymbol: "$",
      isActive: true,
    });

    const result = await service.getVendorProductDetail(42, { country: "us" });

    expect(result.price).toBe(59.99);
    expect(result.displayPrice).toBe(59.99);
    expect(result.currency).toEqual({ symbol: "$", code: "USD" });
    expect(result.marketAvailability).toEqual({
      available: true,
      reason: "AVAILABLE",
      message: "Product is available in selected country",
      countryCode: "US",
      availableStock: 8,
      marketPrice: "59.99",
      marketPriceNumber: 59.99,
      currency: "USD",
    });
  });

  it("marks marketAvailability unavailable when country is not supported or product is out of stock", async () => {
    prisma.ecomProduct.findUnique.mockResolvedValue(baseVendorProduct);
    prisma.country.findUnique.mockResolvedValue({
      code: "AE",
      name: "United Arab Emirates",
      currencyCode: "AED",
      currencySymbol: "AED",
      isActive: true,
    });

    const unavailableMarket = await service.getVendorProductDetail(42, {
      country: "AE",
    });
    expect(unavailableMarket.marketAvailability).toMatchObject({
      available: false,
      reason: "VENDOR_MARKET_INACTIVE",
      countryCode: "AE",
    });

    prisma.country.findUnique.mockResolvedValue({
      code: "US",
      currencyCode: "USD",
      currencySymbol: "$",
      isActive: true,
    });
    prisma.ecomProduct.findUnique.mockResolvedValue({
      ...baseVendorProduct,
      variants: [
        { ...baseVendorProduct.variants[0], stock: 0 },
        { ...baseVendorProduct.variants[1], stock: 0 },
      ],
    });

    const outOfStock = await service.getVendorProductDetail(42, {
      country: "US",
    });
    expect(outOfStock.marketAvailability).toMatchObject({
      available: false,
      reason: "OUT_OF_STOCK",
      availableStock: 0,
      countryCode: "US",
    });
  });

  it("throws NotFoundException when vendor product is missing, inactive, or unapproved", async () => {
    prisma.ecomProduct.findUnique.mockResolvedValue(null);
    await expect(service.getVendorProductDetail(999)).rejects.toThrow(
      NotFoundException,
    );

    prisma.ecomProduct.findUnique.mockResolvedValue({
      ...baseVendorProduct,
      isActive: false,
    });
    await expect(service.getVendorProductDetail(42)).rejects.toThrow(
      NotFoundException,
    );

    prisma.ecomProduct.findUnique.mockResolvedValue({
      ...baseVendorProduct,
      approvalStatus: "PENDING",
    });
    await expect(service.getVendorProductDetail(42)).rejects.toThrow(
      NotFoundException,
    );

    prisma.ecomProduct.findUnique.mockResolvedValue({
      ...baseVendorProduct,
      vendor: { ...baseVendorProduct.vendor, approvalStatus: "PENDING" },
    });
    await expect(service.getVendorProductDetail(42)).rejects.toThrow(
      NotFoundException,
    );
  });

  it("routes getOne to vendor product detail only when isFromVendor is true and preserves P2P lookup otherwise", async () => {
    prisma.ecomProduct.findUnique.mockResolvedValue(baseVendorProduct);
    prisma.marketplaceListing.findUnique.mockResolvedValue({
      id: 42,
      title: "Used Crib",
      zipcode: "600001",
      status: "ACTIVE",
      materials: null,
      colors: null,
      boxContains: null,
      savedBy: [],
      user: { id: 5, name: "Priya", zipcode: "600001", lastWsConnectedAt: null },
      images: [],
      _count: { savedBy: 0 },
    });

    const vendorDetail = await controller.getVendorProductDetail(42, "600002");
    expect(vendorDetail.isFromVendor).toBe(true);

    const listingAsVendor = await controller.getOne(42, "600002", undefined, "true");
    expect(listingAsVendor.isFromVendor).toBe(true);

    const listingAsP2P = await controller.getOne(42, "600002");
    expect(listingAsP2P.isFromVendor).toBe(false);
    expect(listingAsP2P.title).toBe("Used Crib");
  });

  it("browse includes Indian vendor products with India country normalization, unseeded countries fallback, and custom category filtering", async () => {
    const singleCountryIndianProduct = {
      ...baseVendorProduct,
      id: 77,
      name: "Organic Baby Lotion IN",
      category: "Diapers & Care",
      basePrice: 499,
      stock: 10,
      hasVariants: false,
      variants: [],
      markets: [],
    };
    const usOnlyProduct = {
      ...baseVendorProduct,
      id: 88,
      name: "US Stroller",
      originCountryCode: "US",
      vendor: {
        ...baseVendorProduct.vendor,
        primaryCountryCode: "US",
        markets: [{ id: 9, countryCode: "US", isActive: true }],
      },
      markets: [
        {
          id: 90,
          countryCode: "US",
          price: "199.00",
          currency: "USD",
          isActive: true,
          isAvailable: true,
          approvalStatus: "APPROVED",
        },
      ],
    };

    prisma.ecomProduct.findMany.mockResolvedValue([
      baseVendorProduct,
      singleCountryIndianProduct,
      usOnlyProduct,
    ]);
    prisma.ecomProduct.count.mockResolvedValue(3);

    // Countries table empty -> fallback still returns Indian products cleanly
    const resUnseeded = await service.browse({ country: "India" } as any);
    expect(resUnseeded.data.map((item) => item.id)).toEqual([42, 77]);
    expect(resUnseeded.data[0].currency).toEqual({ symbol: "₹", code: "INR" });
    expect(resUnseeded.data.every((item) => item.isFromVendor === true)).toBe(true);

    // Category filter matches custom vendor category string directly
    const customCatRes = await service.browse({
      category: "Diapers & Care",
    } as any);
    expect(customCatRes.data.map((item) => item.id)).toEqual([77]);

    // ListingQueryDto handles empty filter query strings without throwing 400
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      skipMissingProperties: true,
    });
    const parsedQuery = await pipe.transform(
      {
        search: "",
        category: "",
        condition: "",
        country: "",
        isFromVendor: "",
        zipcode: "",
        radiusKm: "",
        minPrice: "",
        maxPrice: "",
        page: "",
        limit: "",
      },
      { type: "query", metatype: ListingQueryDto },
    );
    expect(parsedQuery.category).toBeUndefined();
    expect(parsedQuery.country).toBeUndefined();
    expect(parsedQuery.isFromVendor).toBeUndefined();
    expect(parsedQuery.radiusKm).toBeUndefined();
    expect(parsedQuery.minPrice).toBeUndefined();
    expect(parsedQuery.maxPrice).toBeUndefined();
    expect(parsedQuery.page).toBeUndefined();
    expect(parsedQuery.limit).toBeUndefined();

    const parsedNumericQuery = await pipe.transform(
      { radiusKm: "25", minPrice: "100", maxPrice: "5000", page: "2", limit: "10" },
      { type: "query", metatype: ListingQueryDto },
    );
    expect(parsedNumericQuery.radiusKm).toBe(25);
    expect(parsedNumericQuery.minPrice).toBe(100);
    expect(parsedNumericQuery.maxPrice).toBe(5000);
    expect(parsedNumericQuery.page).toBe(2);
    expect(parsedNumericQuery.limit).toBe(10);
  });

  it("browse lists both marketplace P2P listings and ecom vendor products on page 1 and keeps country-wide vendor products under radius filter", async () => {
    const p2pNewer = [1, 2, 3].map((idx) => ({
      id: idx,
      title: `P2P Item ${idx}`,
      price: 500 + idx,
      zipcode: "560001",
      status: "ACTIVE",
      category: "FEEDING",
      condition: "GOOD",
      materials: null,
      colors: null,
      boxContains: null,
      user: { id: 10 + idx, name: `Seller ${idx}`, zipcode: "560001", lastWsConnectedAt: null },
      images: [],
      _count: { savedBy: 0 },
      createdAt: new Date(`2026-12-17T10:0${idx}:00Z`),
      updatedAt: new Date(`2026-12-17T10:0${idx}:00Z`),
    }));

    prisma.marketplaceListing.findMany.mockResolvedValue(p2pNewer);
    prisma.marketplaceListing.count.mockResolvedValue(3);
    prisma.ecomProduct.findMany.mockResolvedValue([baseVendorProduct]);
    prisma.ecomProduct.count.mockResolvedValue(1);

    const unified = await service.browse({ page: 1, limit: 2 } as any);
    expect(unified.data).toHaveLength(2);
    expect(unified.data.map((d) => d.isFromVendor)).toEqual([false, true]);
    expect(unified.pagination.totalItems).toBe(4);

    // Buyer in Bengaluru (560001) searching with radiusKm still receives pan-India vendor products from Chennai (600001)
    geoService.getZipCodeCoordinates.mockResolvedValue({
      latitude: 12.9716,
      longitude: 77.5946,
      placeName: "Bengaluru, KA",
      country: "India",
      countryCode: "IN",
    });
    geoService.findNearbyZipCodes = jest
      .fn()
      .mockResolvedValue([{ zipcode: "560001" }]);

    const nearbyUnified = await service.browse({
      zipcode: "560001",
      radiusKm: 50,
    } as any);
    expect(nearbyUnified.data.some((d) => d.isFromVendor === false)).toBe(true);
    expect(nearbyUnified.data.some((d) => d.isFromVendor === true && d.id === 42)).toBe(true);

    // Unseeded buyer zipcode does not wipe out active vendor products
    geoService.getZipCodeCoordinates.mockResolvedValue(null);
    geoService.findNearbyZipCodes = jest.fn().mockResolvedValue([]);
    prisma.marketplaceListing.findMany.mockResolvedValue([]);
    const unseededZipBrowse = await service.browse({
      zipcode: "682001",
      radiusKm: 50,
    } as any);
    expect(unseededZipBrowse.data).toHaveLength(1);
    expect(unseededZipBrowse.data[0].isFromVendor).toBe(true);
  });
});
