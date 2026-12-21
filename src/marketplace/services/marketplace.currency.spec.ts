import { BadRequestException, ValidationPipe } from "@nestjs/common";
import {
  MarketplaceCategory,
  MarketplaceCondition,
  Prisma,
} from "@prisma/client";
import { GeolocationService } from "../../requests/services/geolocation.service";
import { UsersController } from "../../users/users.controller";
import { UsersService } from "../../users/users.service";
import { MarketplaceController } from "../controllers/marketplace.controller";
import { CreateListingDto, UpdateListingDto } from "../dto/listing.dto";
import { MarketplaceService } from "./marketplace.service";

describe("Currency Management & Decimal Prices (Users API + Marketplace Listings)", () => {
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
    "10001": {
      zipcode: "10001",
      country: "United States",
      placeName: "New York, NY",
      latitude: 40.7505,
      longitude: -73.9934,
    },
    "99999": {
      zipcode: "99999",
      country: "Kuwait",
      placeName: "Kuwait City",
      latitude: 29.3759,
      longitude: 47.9774,
    },
  };

  let prisma: any;
  let geoService: GeolocationService;
  let usersService: UsersService;
  let usersController: UsersController;
  let marketplaceService: MarketplaceService;
  let marketplaceController: MarketplaceController;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 5,
          name: "Ananya",
          email: "ananya@example.com",
          phone: "+919876543210",
          zipcode: "600001",
          marketplaceListings: [
            {
              id: 10,
              title: "Wooden Crib",
              price: new Prisma.Decimal("1499.950"),
              originPrice: new Prisma.Decimal("2999.500"),
              currencyCode: "INR",
              currencySymbol: "₹",
              images: [],
              _count: { savedBy: 0 },
            },
          ],
        }),
      },
      userAddress: {
        findFirst: jest.fn().mockResolvedValue({
          id: 1,
          userId: 5,
          zipcode: "600001",
          country: "India",
          state: "Tamil Nadu",
          isDefault: true,
        }),
      },
      zipCode: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          return zipDirectory[where.zipcode] ?? null;
        }),
        findMany: jest.fn().mockResolvedValue(Object.values(zipDirectory)),
      },
      marketplaceListing: {
        create: jest.fn().mockImplementation(async ({ data }: any) => ({
          id: 50,
          ...data,
          price: new Prisma.Decimal(data.price),
          originPrice:
            data.originPrice !== undefined
              ? new Prisma.Decimal(data.originPrice)
              : null,
          isDonation: Boolean(data.isDonation),
          isFeatured: Boolean(data.isFeatured),
          status: "ACTIVE",
          user: {
            id: 5,
            name: "Ananya",
            zipcode: data.zipcode,
            lastWsConnectedAt: null,
            _count: { marketplaceListings: 1 },
          },
          images: [],
          _count: { savedBy: 0 },
          createdAt: new Date("2026-12-21T07:00:00Z"),
          updatedAt: new Date("2026-12-21T07:00:00Z"),
        })),
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => ({
          id: where.id,
          userId: 5,
          title: "Updated Listing",
          zipcode: data.zipcode ?? "600001",
          currencyCode: data.currencyCode ?? "INR",
          currencySymbol: data.currencySymbol ?? "₹",
          price: new Prisma.Decimal(data.price ?? "1200.50"),
          originPrice:
            data.originPrice !== undefined
              ? new Prisma.Decimal(data.originPrice)
              : null,
          isDonation: Boolean(data.isDonation),
          status: data.status ?? "ACTIVE",
          user: {
            id: 5,
            name: "Ananya",
            zipcode: data.zipcode ?? "600001",
            lastWsConnectedAt: null,
            _count: { marketplaceListings: 1 },
          },
          images: [],
          _count: { savedBy: 0 },
          createdAt: new Date("2026-12-21T07:00:00Z"),
          updatedAt: new Date("2026-12-21T07:05:00Z"),
        })),
      },
    };

    const configService: any = { get: jest.fn().mockReturnValue(undefined) };
    const notificationsService: any = {
      notifyNearbyUsers: jest.fn().mockResolvedValue(undefined),
    };

    geoService = new GeolocationService(prisma, configService);
    usersService = new UsersService(prisma, geoService);
    usersController = new UsersController(
      usersService,
      {} as any,
      {} as any,
      geoService,
    );
    marketplaceService = new MarketplaceService(
      prisma,
      geoService,
      {} as any,
      notificationsService,
    );
    marketplaceController = new MarketplaceController(marketplaceService);
  });

  it("returns matching country currency and decimals from Users API and Marketplace currency endpoint", async () => {
    const byCountry = await usersController.getCurrency("India");
    expect(byCountry).toMatchObject({
      found: true,
      country: "India",
      countryCode: "IN",
      currency: { symbol: "₹", code: "INR" },
      currencyCode: "INR",
      currencySymbol: "₹",
      decimals: 2,
    });

    const fromSelected = await usersController.getCurrency(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { user: { id: 5 } },
    );
    expect(fromSelected).toMatchObject({
      found: true,
      source: "selectedAddress",
      zipcode: "600001",
      countryCode: "IN",
      currencyCode: "INR",
      currencySymbol: "₹",
      decimals: 2,
    });

    const kuwait = await usersController.getCurrency("Kuwait");
    expect(kuwait).toMatchObject({
      found: true,
      countryCode: "KW",
      currency: { symbol: "KD", code: "KWD" },
      decimals: 3,
    });

    const supported = usersController.listSupportedCurrencies();
    expect(
      supported.data.find((entry) => entry.countryCode === "IN"),
    ).toEqual({
      countryCode: "IN",
      currencyCode: "INR",
      symbol: "₹",
      decimals: 2,
    });

    const legacyZipCurrency = await marketplaceController.getCurrency("600001");
    expect(legacyZipCurrency).toEqual({
      zipcode: "600001",
      found: true,
      country: "India",
      currency: { symbol: "₹", code: "INR" },
    });

    const countryCurrency = await marketplaceController.getCurrency(
      undefined,
      undefined,
      "United Arab Emirates",
    );
    expect(countryCurrency).toMatchObject({
      found: true,
      countryCode: "AE",
      currency: { symbol: "AED", code: "AED" },
      decimals: 2,
    });

    const profile = await usersService.getProfileWithListings(5);
    expect(profile.countryCode).toBe("IN");
    expect(profile.currency).toEqual({ symbol: "₹", code: "INR" });
    expect(profile.currencyDecimals).toBe(2);
    expect(profile.marketplaceListings[0].price).toBe(1499.95);
    expect(profile.marketplaceListings[0].originPrice).toBe(2999.5);
    expect(profile.marketplaceListings[0].currency).toEqual({
      symbol: "₹",
      code: "INR",
    });
  });

  it("supports decimal prices and auto-resolved/explicit currencies when adding and updating listings", async () => {
    const createDto = await pipe.transform(
      {
        title: "Electric Breast Pump",
        price: "1499.95",
        originPrice: 2999.5,
        category: MarketplaceCategory.FEEDING,
        condition: MarketplaceCondition.LIKE_NEW,
        zipcode: "600001",
      },
      { type: "body", metatype: CreateListingDto },
    );
    expect(createDto.price).toBe(1499.95);
    expect(createDto.originPrice).toBe(2999.5);

    const created = await marketplaceController.create(
      { user: { id: 5 } },
      createDto,
    );
    expect(prisma.marketplaceListing.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          price: "1499.95",
          originPrice: "2999.50",
          currencyCode: "INR",
          currencySymbol: "₹",
        }),
      }),
    );
    expect(created.price).toBe(1499.95);
    expect(created.originPrice).toBe(2999.5);
    expect(created.currencyCode).toBe("INR");
    expect(created.currencySymbol).toBe("₹");
    expect(created.currency).toEqual({ symbol: "₹", code: "INR" });

    // Supports 3 decimal places for KWD
    const kwdDto = await pipe.transform(
      {
        title: "Baby Monitor",
        price: 12.345,
        currency: "kwd",
        category: MarketplaceCategory.SAFETY,
        condition: MarketplaceCondition.GOOD,
        zipcode: "99999",
      },
      { type: "body", metatype: CreateListingDto },
    );
    const kwdListing = await marketplaceController.create(
      { user: { id: 5 } },
      kwdDto,
    );
    expect(kwdListing.price).toBe(12.345);
    expect(kwdListing.currencyCode).toBe("KWD");
    expect(kwdListing.currency).toEqual({ symbol: "KD", code: "KWD" });

    // Update listing currency & decimal price
    prisma.marketplaceListing.findUnique.mockResolvedValueOnce({
      id: 50,
      userId: 5,
      zipcode: "600001",
      isDonation: false,
      status: "ACTIVE",
      currencyCode: "INR",
      currencySymbol: "₹",
    });
    const updateDto = await pipe.transform(
      { price: "24.99", currencyCode: "USD" },
      { type: "body", metatype: UpdateListingDto },
    );
    const updated = await marketplaceController.update(
      { user: { id: 5 } },
      50,
      updateDto,
    );
    expect(updated.price).toBe(24.99);
    expect(updated.currencyCode).toBe("USD");
    expect(updated.currency).toEqual({ symbol: "$", code: "USD" });

    // Donation forces price 0 while preserving matching currency
    const donation = await marketplaceService.create(5, {
      title: "Free Baby Clothes",
      price: 100.5,
      isDonation: true,
      category: MarketplaceCategory.CLOTHING,
      condition: MarketplaceCondition.GOOD,
      zipcode: "600001",
    });
    expect(donation.price).toBe(0);
    expect(donation.currency).toEqual({ symbol: "₹", code: "INR" });
  });

  it("rejects excessive decimal places for currency, negative prices, and unsupported currency codes", async () => {
    await expect(
      marketplaceService.create(5, {
        title: "Over-precise INR Item",
        price: 10.123,
        currency: "INR",
        category: MarketplaceCategory.TOYS,
        condition: MarketplaceCondition.GOOD,
        zipcode: "600001",
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      marketplaceService.create(5, {
        title: "Invalid Currency Item",
        price: 50,
        currency: "XYZ",
        category: MarketplaceCategory.TOYS,
        condition: MarketplaceCondition.GOOD,
        zipcode: "600001",
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          title: "Too Many Decimals",
          price: 10.1234,
          category: MarketplaceCategory.TOYS,
          condition: MarketplaceCondition.GOOD,
          zipcode: "600001",
        },
        { type: "body", metatype: CreateListingDto },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        {
          title: "Negative Price",
          price: -5.5,
          category: MarketplaceCategory.TOYS,
          condition: MarketplaceCondition.GOOD,
          zipcode: "600001",
        },
        { type: "body", metatype: CreateListingDto },
      ),
    ).rejects.toThrow();
  });
});
