import { BadRequestException, ValidationPipe } from "@nestjs/common";
import { MarketplaceCategory, MarketplaceCondition } from "@prisma/client";
import { EcomProductsController } from "../ecom/controllers/ecom-products.controller";
import { ProductQueryDto } from "../ecom/dto/product.dto";
import { EcomProductsService } from "../ecom/services/ecom-products.service";
import { MarketplaceController } from "../marketplace/controllers/marketplace.controller";
import { ListingQueryDto } from "../marketplace/dto/listing.dto";
import { MarketplaceService } from "../marketplace/services/marketplace.service";
import { GeolocationController } from "./controllers/geolocation.controller";
import { GeolocationService } from "./services/geolocation.service";

describe("OpenStreetMap Reverse Geocoding & Coordinate Country Filtering", () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
    skipMissingProperties: true,
  });

  const zipDirectory: Record<
    string,
    {
      zipcode: string;
      country: string;
      placeName: string;
      latitude: number;
      longitude: number;
    }
  > = {
    "600001": {
      zipcode: "600001",
      country: "India",
      placeName: "Chennai, TN",
      latitude: 13.0827,
      longitude: 80.2707,
    },
    "600020": {
      zipcode: "600020",
      country: "India",
      placeName: "Adyar, Chennai",
      latitude: 13.0068,
      longitude: 80.2574,
    },
    "560001": {
      zipcode: "560001",
      country: "IN",
      placeName: "Bengaluru, KA",
      latitude: 12.9716,
      longitude: 77.5946,
    },
    "10001": {
      zipcode: "10001",
      country: "United States",
      placeName: "New York, NY",
      latitude: 40.7505,
      longitude: -73.9934,
    },
  };

  const sampleP2PChennaiNear = {
    id: 1,
    userId: 21,
    title: "Chennai Wooden Bassinet",
    description: "Near Marina",
    price: 2500,
    quantity: null,
    category: MarketplaceCategory.CRADLES,
    condition: MarketplaceCondition.GOOD,
    zipcode: "600001",
    placeName: "Chennai, TN",
    materials: null,
    colors: null,
    boxContains: null,
    isDonation: false,
    isFeatured: false,
    status: "ACTIVE",
    donorBabyAge: null,
    user: {
      id: 21,
      name: "Kavya",
      zipcode: "600001",
      lastWsConnectedAt: null,
      _count: { marketplaceListings: 1 },
    },
    images: [],
    _count: { savedBy: 0 },
    // Older than Adyar listing so nearest-first sorting is explicitly verified
    createdAt: new Date("2026-12-17T08:00:00Z"),
    updatedAt: new Date("2026-12-17T08:00:00Z"),
  };

  const sampleP2PChennaiAdyar = {
    id: 3,
    userId: 23,
    title: "Adyar Baby Stroller",
    description: "Adyar pickup",
    price: 3500,
    quantity: null,
    category: MarketplaceCategory.STROLLERS,
    condition: MarketplaceCondition.LIKE_NEW,
    zipcode: "600020",
    placeName: "Adyar, Chennai",
    materials: null,
    colors: null,
    boxContains: null,
    isDonation: false,
    isFeatured: false,
    status: "ACTIVE",
    donorBabyAge: null,
    user: {
      id: 23,
      name: "Divya",
      zipcode: "600020",
      lastWsConnectedAt: null,
      _count: { marketplaceListings: 1 },
    },
    images: [],
    _count: { savedBy: 0 },
    createdAt: new Date("2026-12-18T11:00:00Z"),
    updatedAt: new Date("2026-12-18T11:00:00Z"),
  };

  const sampleP2PBengaluru = {
    id: 4,
    userId: 24,
    title: "Bengaluru Baby Crib",
    description: "Solid wood crib",
    price: 3000,
    quantity: null,
    category: MarketplaceCategory.CRADLES,
    condition: MarketplaceCondition.GOOD,
    zipcode: "560001",
    placeName: "Bengaluru, KA",
    materials: null,
    colors: null,
    boxContains: null,
    isDonation: false,
    isFeatured: false,
    status: "ACTIVE",
    donorBabyAge: null,
    user: {
      id: 24,
      name: "Meera",
      zipcode: "560001",
      lastWsConnectedAt: null,
      _count: { marketplaceListings: 1 },
    },
    images: [],
    _count: { savedBy: 0 },
    createdAt: new Date("2026-12-18T10:00:00Z"),
    updatedAt: new Date("2026-12-18T10:00:00Z"),
  };

  const sampleP2PUS = {
    id: 2,
    userId: 22,
    title: "NYC Double Stroller",
    description: "US listing",
    price: 150,
    quantity: null,
    category: MarketplaceCategory.STROLLERS,
    condition: MarketplaceCondition.LIKE_NEW,
    zipcode: "10001",
    placeName: "New York, NY",
    materials: null,
    colors: null,
    boxContains: null,
    isDonation: false,
    isFeatured: false,
    status: "ACTIVE",
    donorBabyAge: null,
    user: {
      id: 22,
      name: "Alice",
      zipcode: "10001",
      lastWsConnectedAt: null,
      _count: { marketplaceListings: 1 },
    },
    images: [],
    _count: { savedBy: 0 },
    createdAt: new Date("2026-12-18T09:00:00Z"),
    updatedAt: new Date("2026-12-18T09:00:00Z"),
  };

  const sampleVendorIndia = {
    id: 101,
    vendorId: 7,
    category: "Breast Pumps",
    name: "MomCare Electric Pump (Bengaluru)",
    description: "Ships within India",
    basePrice: 4499,
    stock: 10,
    hasVariants: false,
    isActive: true,
    zipcode: "560001",
    tags: null,
    averageRating: 4.9,
    totalReviews: 4,
    vendor: {
      id: 7,
      userId: 70,
      storeName: "MomCare India",
      logoUrl: null,
      zipcode: "560001",
      isVerified: true,
      isActive: true,
      user: { id: 70, name: "MomCare India", lastWsConnectedAt: null },
    },
    images: [],
    variants: [],
    _count: { reviews: 4 },
    createdAt: new Date("2026-12-18T08:00:00Z"),
    updatedAt: new Date("2026-12-18T08:00:00Z"),
  };

  const sampleVendorUS = {
    id: 102,
    vendorId: 8,
    category: "Feeding",
    name: "NY Glass Bottle Set",
    description: "US domestic product",
    basePrice: 39.99,
    stock: 15,
    hasVariants: false,
    isActive: true,
    zipcode: "10001",
    tags: null,
    averageRating: 4.7,
    totalReviews: 2,
    vendor: {
      id: 8,
      userId: 80,
      storeName: "NY Baby Goods",
      logoUrl: null,
      zipcode: "10001",
      isVerified: true,
      isActive: true,
      user: { id: 80, name: "NY Baby Goods", lastWsConnectedAt: null },
    },
    images: [],
    variants: [],
    _count: { reviews: 2 },
    createdAt: new Date("2026-12-18T07:00:00Z"),
    updatedAt: new Date("2026-12-18T07:00:00Z"),
  };

  let originalFetch: typeof global.fetch;
  let fetchMock: jest.Mock;
  let prisma: any;
  let geoService: GeolocationService;
  let geoController: GeolocationController;
  let marketplaceController: MarketplaceController;
  let productsController: EcomProductsController;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchMock = jest.fn();
    global.fetch = fetchMock as any;

    prisma = {
      userAddress: {
        // Logged-in user happens to have US default address saved, to verify query lat/lon overrides it
        findFirst: jest.fn().mockResolvedValue({
          id: 99,
          zipcode: "10001",
          country: "United States",
          state: "New York",
        }),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({ zipcode: "10001" }),
      },
      zipCode: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          return zipDirectory[where.zipcode] ?? null;
        }),
        findMany: jest.fn().mockImplementation(async ({ where }: any = {}) => {
          const list: string[] | undefined = where?.zipcode?.in;
          const all = Object.values(zipDirectory);
          return list ? all.filter((z) => list.includes(z.zipcode)) : all;
        }),
      },
      marketplaceListing: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            sampleP2PChennaiNear,
            sampleP2PChennaiAdyar,
            sampleP2PBengaluru,
            sampleP2PUS,
          ]),
        count: jest.fn().mockResolvedValue(4),
      },
      ecomProduct: {
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          const all = [sampleVendorIndia, sampleVendorUS];
          if (where?.zipcode?.in) {
            return all.filter((p) => where.zipcode.in.includes(p.zipcode));
          }
          if (where?.zipcode && typeof where.zipcode === "string") {
            return all.filter((p) => p.zipcode === where.zipcode);
          }
          return all;
        }),
        count: jest.fn().mockImplementation(async ({ where }: any) => {
          const all = [sampleVendorIndia, sampleVendorUS];
          if (where?.zipcode?.in) {
            return all.filter((p) => where.zipcode.in.includes(p.zipcode))
              .length;
          }
          return all.length;
        }),
      },
    };

    const configService: any = { get: jest.fn().mockReturnValue(undefined) };
    geoService = new GeolocationService(prisma, configService);
    geoController = new GeolocationController(geoService);
    const marketplaceService = new MarketplaceService(
      prisma,
      geoService,
      {} as any,
      {} as any,
    );
    marketplaceController = new MarketplaceController(marketplaceService);
    const productsService = new EcomProductsService(
      prisma,
      geoService,
      {} as any,
    );
    productsController = new EcomProductsController(productsService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it("reverse geocodes latitude and longitude via OpenStreetMap Nominatim, caches results, and validates bounds", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        display_name: "Chennai, Tamil Nadu, India",
        address: {
          city: "Chennai",
          state: "Tamil Nadu",
          postcode: "600001",
          country: "India",
          country_code: "in",
        },
      }),
    });

    const first = await geoController.reverseGeocode("13.0827", "80.2707");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain(
      "https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=13.0827&lon=80.2707&addressdetails=1",
    );
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({
      "Accept-Language": "en",
    });
    expect(first).toEqual({
      found: true,
      country: "India",
      countryCode: "IN",
      state: "Tamil Nadu",
      postcode: "600001",
      displayName: "Chennai, Tamil Nadu, India",
      latitude: 13.0827,
      longitude: 80.2707,
      currency: { symbol: "₹", code: "INR" },
    });

    // Cached repeat does not invoke fetch again
    const second = await geoService.reverseGeocodeCoordinates(13.0827, 80.2707);
    expect(second?.state).toBe("Tamil Nadu");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(
      geoService.reverseGeocodeCoordinates(95, 80.27),
    ).rejects.toThrow(BadRequestException);
    await expect(
      geoService.resolveBrowseLocation({ latitude: 13.0827 }),
    ).rejects.toThrow(BadRequestException);
  });

  it("sorts P2P listings nearby-to-farther across countries by default (with strictCountry opt-in) while keeping OSM country filtering on vendor products", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("lat=13.0827")) {
        return {
          ok: true,
          json: async () => ({
            display_name: "Chennai, Tamil Nadu, India",
            address: {
              state: "Tamil Nadu",
              postcode: "600001",
              country: "India",
              country_code: "in",
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          display_name: "Manhattan, New York, United States",
          address: {
            state: "New York",
            postcode: "10001",
            country: "United States",
            country_code: "us",
          },
        }),
      };
    });

    const mQuery = await pipe.transform(
      { latitude: "13.0827", longitude: "80.2707" },
      { type: "query", metatype: ListingQueryDto },
    );
    const pQuery = await pipe.transform(
      { lat: "13.0827", lng: "80.2707" },
      { type: "query", metatype: ProductQueryDto },
    );

    // Default (strictCountry omitted/false):
    // - P2P listings return all countries sorted nearby -> farther by straight-line distance
    // - Vendor products remain filtered strictly to OSM country ("IN")
    const marketplaceIndia = await marketplaceController.browse(mQuery, {
      user: { id: 5 },
    });
    expect(marketplaceIndia.location).toEqual({
      source: "coordinates",
      addressId: null,
      zipcode: null,
      postalCode: "600001",
      country: "India",
      countryCode: "IN",
      state: "Tamil Nadu",
      latitude: 13.0827,
      longitude: 80.2707,
      currency: { symbol: "₹", code: "INR" },
    });

    const p2pItems = marketplaceIndia.data.filter((d) => !d.isFromVendor);
    expect(p2pItems.map((d) => d.title)).toEqual([
      "Chennai Wooden Bassinet", // ~0 km (IN)
      "Adyar Baby Stroller", // ~8.5 km (IN)
      "Bengaluru Baby Crib", // ~290 km (IN)
      "NYC Double Stroller", // ~13,500 km (US)
    ]);
    for (let i = 1; i < p2pItems.length; i++) {
      expect(p2pItems[i].distanceKm!).toBeGreaterThanOrEqual(
        p2pItems[i - 1].distanceKm!,
      );
    }

    const vendorTitles = marketplaceIndia.data
      .filter((d) => d.isFromVendor)
      .map((d) => d.title);
    expect(vendorTitles).toEqual(["MomCare Electric Pump (Bengaluru)"]);

    // Optional strictCountry=true restricts P2P listings to India while keeping nearest-first sorting
    const strictQuery = await pipe.transform(
      { latitude: "13.0827", longitude: "80.2707", strictCountry: "true" },
      { type: "query", metatype: ListingQueryDto },
    );
    const strictMarketplaceIndia = await marketplaceController.browse(
      strictQuery,
      { user: { id: 5 } },
    );
    expect(
      strictMarketplaceIndia.data
        .filter((d) => !d.isFromVendor)
        .map((d) => d.title),
    ).toEqual([
      "Chennai Wooden Bassinet",
      "Adyar Baby Stroller",
      "Bengaluru Baby Crib",
    ]);
    expect(
      strictMarketplaceIndia.data
        .filter((d) => d.isFromVendor)
        .map((d) => d.title),
    ).toEqual(["MomCare Electric Pump (Bengaluru)"]);

    // Explicit radiusKm still caps P2P straight-line distance cleanly
    const marketplaceIndia50Km = await marketplaceController.browse(
      { latitude: 13.0827, longitude: 80.2707, radiusKm: 50, isFromVendor: false },
      { user: { id: 5 } },
    );
    expect(marketplaceIndia50Km.data.map((d) => d.title)).toEqual([
      "Chennai Wooden Bassinet",
      "Adyar Baby Stroller",
    ]);

    const productsIndia = await productsController.findAll(pQuery, {
      user: { id: 5 },
    });
    expect(productsIndia.location).toEqual({
      source: "coordinates",
      addressId: null,
      zipcode: null,
      postalCode: "600001",
      country: "India",
      countryCode: "IN",
      state: "Tamil Nadu",
      latitude: 13.0827,
      longitude: 80.2707,
      currency: { symbol: "₹", code: "INR" },
    });
    expect(productsIndia.data.map((p: any) => p.name)).toEqual([
      "MomCare Electric Pump (Bengaluru)",
    ]);

    // NYC coordinates: default puts NYC P2P first and filters vendor products to US;
    // strictCountry=true keeps only US P2P + US vendor product
    const marketplaceUS = await marketplaceController.browse({
      latitude: 40.7505,
      longitude: -73.9934,
    });
    expect(marketplaceUS.location?.countryCode).toBe("US");
    expect(marketplaceUS.location?.state).toBe("New York");
    expect(
      marketplaceUS.data.filter((d) => !d.isFromVendor)[0].title,
    ).toBe("NYC Double Stroller");
    expect(
      marketplaceUS.data.filter((d) => d.isFromVendor).map((d) => d.title),
    ).toEqual(["NY Glass Bottle Set"]);

    const strictUS = await marketplaceController.browse({
      latitude: 40.7505,
      longitude: -73.9934,
      countryStrict: true,
    });
    expect(strictUS.data.map((d) => d.title)).toEqual([
      "NYC Double Stroller",
      "NY Glass Bottle Set",
    ]);

    const productsUS = await productsController.findAll({
      lat: 40.7505,
      lon: -73.9934,
    });
    expect(productsUS.location?.state).toBe("New York");
    expect(productsUS.data.map((p: any) => p.name)).toEqual([
      "NY Glass Bottle Set",
    ]);
  });

  it("excludes vendor products when OSM cannot resolve coordinates while returning empty P2P under strictCountry=true", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ error: "Unable to geocode" }),
    });

    const marketplaceRes = await marketplaceController.browse({
      latitude: 0,
      longitude: 0,
    });
    expect(marketplaceRes.location).toMatchObject({
      source: "coordinates",
      country: null,
      countryCode: null,
      state: null,
    });
    expect(marketplaceRes.data.filter((d) => d.isFromVendor)).toEqual([]);
    expect(marketplaceRes.data.filter((d) => !d.isFromVendor)).toHaveLength(4);

    const strictRes = await marketplaceController.browse({
      latitude: 0,
      longitude: 0,
      strictCountry: true,
    });
    expect(strictRes.data).toEqual([]);

    const productsRes = await productsController.findAll({
      latitude: 0,
      longitude: 0,
    });
    expect(productsRes.location).toMatchObject({
      source: "coordinates",
      country: null,
      countryCode: null,
      state: null,
    });
    expect(productsRes.data).toEqual([]);
  });
});
