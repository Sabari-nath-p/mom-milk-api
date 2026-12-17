import { NotFoundException } from "@nestjs/common";
import { MarketplaceService } from "./marketplace.service";
import { MarketplaceController } from "../controllers/marketplace.controller";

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
    categoryId: 3,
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
    category: {
      id: 3,
      name: "PUMPS",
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
        update: jest.fn().mockResolvedValue({}),
      },
      marketplaceListing: {
        findUnique: jest.fn(),
      },
      country: {
        findUnique: jest.fn(),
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
});
