import { NotFoundException, ValidationPipe } from "@nestjs/common";
import { MarketplaceCategory, MarketplaceCondition } from "@prisma/client";
import { MarketplaceController } from "../controllers/marketplace.controller";
import { ListingQueryDto } from "../dto/listing.dto";
import { MarketplaceService } from "./marketplace.service";

const flushPromises = () => new Promise((resolve) => setImmediate(resolve));

describe("MarketplaceService & MarketplaceController (Unified P2P + Vendor Ecom)", () => {
  let service: MarketplaceService;
  let controller: MarketplaceController;
  let prisma: any;
  let geoService: any;

  const sampleP2PListing = {
    id: 1,
    userId: 11,
    title: "Pre-owned Wooden Crib",
    description: "Gently used",
    price: 3500,
    quantity: null,
    category: MarketplaceCategory.CRADLES,
    condition: MarketplaceCondition.GOOD,
    zipcode: "560001",
    placeName: "Bengaluru, KA",
    materials: JSON.stringify(["Wood"]),
    colors: null,
    boxContains: null,
    isDonation: false,
    isFeatured: false,
    status: "ACTIVE",
    donorBabyAge: null,
    user: {
      id: 11,
      name: "Meera",
      zipcode: "560001",
      lastWsConnectedAt: null,
      _count: { marketplaceListings: 2 },
    },
    images: [{ id: 1, url: "https://cdn.example.com/crib.jpg", isPrimary: true, sortOrder: 0 }],
    _count: { savedBy: 1 },
    createdAt: new Date("2026-12-17T10:00:00Z"),
    updatedAt: new Date("2026-12-17T10:00:00Z"),
  };

  const sampleVendorProduct = {
    id: 1,
    vendorId: 7,
    category: "Breast Pumps",
    name: "Hospital Grade Breast Pump",
    description: "Dual electric breast pump",
    basePrice: 4499,
    stock: 0,
    hasVariants: true,
    isActive: true,
    zipcode: "600001",
    tags: JSON.stringify(["pump", "feeding"]),
    averageRating: 4.8,
    totalReviews: 2,
    impressions: 50,
    views: 10,
    vendor: {
      id: 7,
      userId: 70,
      storeName: "MomCare India",
      logoUrl: "https://cdn.example.com/logo.png",
      zipcode: "600001",
      address: "Chennai, TN",
      isVerified: true,
      isActive: true,
      user: { id: 70, name: "MomCare India", lastWsConnectedAt: null },
    },
    images: [{ id: 10, productId: 1, variantId: null, url: "https://cdn.example.com/pump.jpg", altText: "Pump", isPrimary: true, sortOrder: 0 }],
    variants: [{ id: 21, productId: 1, name: "24mm", price: 4499, stock: 5, isActive: true, images: [] }],
    reviews: [],
    _count: { reviews: 2 },
    createdAt: new Date("2026-12-16T09:00:00Z"),
    updatedAt: new Date("2026-12-16T09:00:00Z"),
  };

  beforeEach(() => {
    prisma = {
      marketplaceListing: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn(),
      },
      ecomProduct: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
      zipCode: {
        findMany: jest.fn().mockResolvedValue([
          {
            zipcode: "560001",
            latitude: 12.9716,
            longitude: 77.5946,
            country: "India",
            placeName: "Bengaluru, KA",
          },
          {
            zipcode: "600001",
            latitude: 13.0827,
            longitude: 80.2707,
            country: "India",
            placeName: "Chennai, TN",
          },
        ]),
      },
    };

    geoService = {
      getZipCodeCoordinates: jest.fn().mockImplementation(async (zip: string) => {
        if (zip === "560001") {
          return {
            latitude: 12.9716,
            longitude: 77.5946,
            country: "India",
            placeName: "Bengaluru, KA",
          };
        }
        if (zip === "600001") {
          return {
            latitude: 13.0827,
            longitude: 80.2707,
            country: "India",
            placeName: "Chennai, TN",
          };
        }
        return null;
      }),
      findNearbyZipCodes: jest.fn().mockResolvedValue([{ zipcode: "560001" }]),
      calculateDistance: jest.fn().mockReturnValue(290.5),
    };

    service = new MarketplaceService(prisma, geoService, {} as any, {} as any);
    controller = new MarketplaceController(service);
  });

  it("returns both P2P marketplace listings (isFromVendor: false) and vendor ecom products (isFromVendor: true) on browse", async () => {
    prisma.marketplaceListing.findMany.mockResolvedValue([sampleP2PListing]);
    prisma.marketplaceListing.count.mockResolvedValue(1);
    prisma.ecomProduct.findMany.mockResolvedValue([sampleVendorProduct]);
    prisma.ecomProduct.count.mockResolvedValue(1);

    const res = await controller.browse({});

    expect(res.data).toHaveLength(2);
    expect(res.data[0].isFromVendor).toBe(false);
    expect(res.data[0].title).toBe("Pre-owned Wooden Crib");
    expect(res.data[0].currency).toEqual({ symbol: "₹", code: "INR" });
    expect(res.data[1].isFromVendor).toBe(true);
    expect(res.data[1].title).toBe("Hospital Grade Breast Pump");
    expect(res.data[1].category).toBe("Breast Pumps");
    expect(res.data[1].ecomCategory).toBe("Breast Pumps");
    expect(res.data[1].currency).toEqual({ symbol: "₹", code: "INR" });
    expect(res.pagination.totalItems).toBe(2);
  });

  it("filters strictly by isFromVendor=true or isFromVendor=false", async () => {
    prisma.marketplaceListing.findMany.mockResolvedValue([sampleP2PListing]);
    prisma.marketplaceListing.count.mockResolvedValue(1);
    prisma.ecomProduct.findMany.mockResolvedValue([sampleVendorProduct]);
    prisma.ecomProduct.count.mockResolvedValue(1);

    const vendorOnly = await service.browse({ isFromVendor: true });
    expect(vendorOnly.data).toHaveLength(1);
    expect(vendorOnly.data[0].isFromVendor).toBe(true);

    const p2pOnly = await service.browse({ isFromVendor: false });
    expect(p2pOnly.data).toHaveLength(1);
    expect(p2pOnly.data[0].isFromVendor).toBe(false);
  });

  it("matches vendor category strings under MarketplaceCategory filters and skips non-NEW condition filters", async () => {
    prisma.ecomProduct.findMany.mockResolvedValue([sampleVendorProduct]);
    prisma.ecomProduct.count.mockResolvedValue(1);

    const feedingRes = await service.browse({
      category: MarketplaceCategory.FEEDING,
    });
    expect(feedingRes.data).toHaveLength(1);
    expect(feedingRes.data[0].isFromVendor).toBe(true);

    const usedRes = await service.browse({
      condition: MarketplaceCondition.GOOD,
    });
    expect(usedRes.data).toHaveLength(0);
  });

  it("keeps same-country vendor ecom products when P2P radius filter is active", async () => {
    prisma.marketplaceListing.findMany.mockResolvedValue([sampleP2PListing]);
    prisma.marketplaceListing.count.mockResolvedValue(1);
    prisma.ecomProduct.findMany.mockResolvedValue([sampleVendorProduct]);
    prisma.ecomProduct.count.mockResolvedValue(1);

    const res = await service.browse({ zipcode: "560001", radiusKm: 50 });
    expect(res.data).toHaveLength(2);
    expect(res.data.some((d) => d.isFromVendor === false)).toBe(true);
    expect(res.data.some((d) => d.isFromVendor === true)).toBe(true);
  });

  it("parses ListingQueryDto empty query strings to undefined instead of 0", async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      skipMissingProperties: true,
    });

    const empty = await pipe.transform(
      {
        search: "",
        category: "",
        condition: "",
        zipcode: "",
        radiusKm: "",
        minPrice: "",
        maxPrice: "",
        isFeatured: "",
        isFromVendor: "",
        page: "",
        limit: "",
      },
      { type: "query", metatype: ListingQueryDto },
    );

    expect(empty.radiusKm).toBeUndefined();
    expect(empty.minPrice).toBeUndefined();
    expect(empty.maxPrice).toBeUndefined();
    expect(empty.isFromVendor).toBeUndefined();
    expect(empty.page).toBeUndefined();
    expect(empty.limit).toBeUndefined();

    const parsed = await pipe.transform(
      { isFromVendor: "true", radiusKm: "20", minPrice: "100", page: "1" },
      { type: "query", metatype: ListingQueryDto },
    );
    expect(parsed.isFromVendor).toBe(true);
    expect(parsed.radiusKm).toBe(20);
    expect(parsed.minPrice).toBe(100);
    expect(parsed.page).toBe(1);
  });

  it("supports vendor product details via /vendor-products/:id and /listings/:id?isFromVendor=true without colliding with P2P ID 1", async () => {
    prisma.marketplaceListing.findUnique.mockResolvedValue({
      ...sampleP2PListing,
      savedBy: [],
    });
    prisma.ecomProduct.findUnique.mockResolvedValue(sampleVendorProduct);

    const p2pDetail = await controller.getOne(1, "560001");
    expect(p2pDetail.isFromVendor).toBe(false);
    expect(p2pDetail.title).toBe("Pre-owned Wooden Crib");

    const vendorViaListing = await controller.getOne(1, "560001", "true");
    expect(vendorViaListing.isFromVendor).toBe(true);
    expect((vendorViaListing.vendor as any).description).toBeUndefined();

    const vendorDirect = await controller.getVendorProductDetail(1, "560001");
    await flushPromises();
    expect(vendorDirect.isFromVendor).toBe(true);
    expect(vendorDirect.variants).toHaveLength(1);
    expect(prisma.ecomProduct.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { views: { increment: 1 } },
    });

    prisma.ecomProduct.findUnique.mockResolvedValue({
      ...sampleVendorProduct,
      isActive: false,
    });
    await expect(service.getVendorProductDetail(1)).rejects.toThrow(
      NotFoundException,
    );
  });
});
