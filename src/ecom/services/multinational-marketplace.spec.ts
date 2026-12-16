import { BadRequestException } from "@nestjs/common";
import {
  EcomOrderStatus,
  Prisma,
  ProductApprovalStatus,
  VendorApprovalStatus,
} from "@prisma/client";
import { GeolocationService } from "../../requests/services/geolocation.service";
import { EcomCartService } from "./ecom-cart.service";
import { EcomOrdersService } from "./ecom-orders.service";
import { EcomProductsService } from "./ecom-products.service";
import { ProductMarketService } from "./product-market.service";
import { VendorMarketService } from "./vendor-market.service";
import { VendorService } from "./vendor.service";

describe("Simplified Multinational Marketplace", () => {
  const COUNTRIES: Record<string, any> = {
    US: {
      code: "US",
      name: "United States",
      currencyCode: "USD",
      requiresPostalCode: true,
      postalCodeRegex: "^\\d{5}(-\\d{4})?$",
      postalCodeExample: "10001",
      isActive: true,
    },
    IN: {
      code: "IN",
      name: "India",
      currencyCode: "INR",
      requiresPostalCode: true,
      postalCodeRegex: "^\\d{6}$",
      postalCodeExample: "600001",
      isActive: true,
    },
    AE: {
      code: "AE",
      name: "United Arab Emirates",
      currencyCode: "AED",
      requiresPostalCode: false,
      postalCodeRegex: null,
      postalCodeExample: null,
      isActive: true,
    },
    CA: {
      code: "CA",
      name: "Canada",
      currencyCode: "CAD",
      requiresPostalCode: true,
      postalCodeRegex: "^[A-Za-z]\\d[A-Za-z][ -]?\\d[A-Za-z]\\d$",
      postalCodeExample: "M5V 2T6",
      isActive: true,
    },
  };

  describe("1. Country Management & Postal/Postal-less Validation", () => {
    it("supports countries with required postal codes and postal-less countries like UAE", async () => {
      const prismaGeo: any = {
        country: {
          findUnique: jest.fn(({ where }: any) =>
            Promise.resolve(COUNTRIES[where.code] ?? null),
          ),
        },
        adminDivision: {
          count: jest.fn().mockResolvedValue(0),
          findFirst: jest.fn().mockResolvedValue(null),
        },
        zipCode: { findFirst: jest.fn().mockResolvedValue(null) },
      };

      const geo = new GeolocationService(prismaGeo, { get: jest.fn() } as any);

      const uaeOk = await geo.validateInternationalAddress({
        countryCode: "AE",
        regionCode: "DXB",
        city: "Dubai",
        addressLine1: "Sheikh Zayed Road",
      });
      expect(uaeOk.valid).toBe(true);
      expect(uaeOk.countryCode).toBe("AE");

      const usMissingZip = await geo.validateInternationalAddress({
        countryCode: "US",
        regionCode: "CA",
        city: "Los Angeles",
        addressLine1: "123 Sunset Blvd",
      });
      expect(usMissingZip.valid).toBe(false);
      expect(
        usMissingZip.errors.some((e) => e.toLowerCase().includes("postal")),
      ).toBe(true);

      const usBadZip = await geo.validateInternationalAddress({
        countryCode: "US",
        postalCode: "NOTAZIP",
        city: "Los Angeles",
        addressLine1: "123 Sunset Blvd",
      });
      expect(usBadZip.valid).toBe(false);
    });
  });

  describe("2. Vendor Operating Markets Separate From Business Country", () => {
    it("keeps registered primaryCountryCode separate from operating VendorMarket countries", async () => {
      const marketUpserts: any[] = [];
      const prismaVendor: any = {
        country: {
          findUnique: jest.fn(({ where }: any) =>
            Promise.resolve(COUNTRIES[where.code] ?? null),
          ),
        },
        user: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 9, email: "v@test.com" }),
        },
        vendor: {
          create: jest.fn().mockResolvedValue({ id: 10, userId: 9, primaryCountryCode: "IN" }),
          findUnique: jest.fn().mockResolvedValue(null),
          update: jest.fn().mockResolvedValue({ id: 10 }),
        },
        vendorMarket: {
          upsert: jest.fn(({ create }: any) => {
            marketUpserts.push(create);
            return Promise.resolve(create);
          }),
          updateMany: jest.fn(),
        },
        otpVerification: { create: jest.fn() },
        $transaction: jest.fn(async (cb: any) =>
          cb({
            vendorMarket: {
              upsert: jest.fn(({ create }: any) => {
                marketUpserts.push(create);
                return Promise.resolve({ ...create, country: COUNTRIES[create.countryCode] });
              }),
              updateMany: jest.fn(),
            },
          }),
        ),
      };

      const vendorService = new VendorService(prismaVendor, {
        sendOtpEmail: jest.fn(),
      } as any);

      // Register Indian business operating only in US and AE
      await vendorService.directRegister({
        name: "Asha",
        email: "v@test.com",
        phone: "+919999999999",
        password: "Password123!",
        storeName: "Global Baby Store",
        primaryCountryCode: "IN",
        zipcode: "600001",
        operatingCountries: ["US", "AE"],
      });

      expect(marketUpserts.map((m) => m.countryCode)).toEqual(["US", "AE"]);
      expect(marketUpserts.map((m) => m.countryCode)).not.toContain("IN");

      // Configuring VendorMarket independently via VendorMarketService
      const vmService = new VendorMarketService(prismaVendor);
      marketUpserts.length = 0;
      await vmService.configureMarkets(10, {
        primaryCountryCode: "IN",
        markets: [
          { countryCode: "US", defaultCurrency: "USD" },
          { countryCode: "CA", defaultCurrency: "CAD" },
        ],
      });
      expect(marketUpserts.map((m) => m.countryCode)).toEqual(["US", "CA"]);
    });
  });

  describe("3 & 4. Master Product Markets, Country Enable/Disable & Customer Listing", () => {
    it("evaluates single master product availability per country and filters GET /ecom/products", async () => {
      const sampleProduct = {
        id: 1,
        vendorId: 10,
        name: "Organic Swaddle",
        basePrice: 100,
        stock: 15,
        hasVariants: false,
        isActive: true,
        approvalStatus: ProductApprovalStatus.APPROVED,
        variants: [],
        markets: [
          {
            countryCode: "US",
            price: new Prisma.Decimal("29.99"),
            currency: "USD",
            isActive: true,
            isAvailable: true,
            approvalStatus: ProductApprovalStatus.APPROVED,
            minOrderQty: 1,
          },
          {
            countryCode: "AE",
            price: new Prisma.Decimal("110.00"),
            currency: "AED",
            isActive: true,
            isAvailable: true,
            approvalStatus: ProductApprovalStatus.APPROVED,
            minOrderQty: 1,
          },
          {
            countryCode: "IN",
            price: new Prisma.Decimal("1999.00"),
            currency: "INR",
            isActive: false, // Disabled in IN!
            isAvailable: true,
            approvalStatus: ProductApprovalStatus.APPROVED,
            minOrderQty: 1,
          },
        ],
        vendor: {
          id: 10,
          isActive: true,
          approvalStatus: VendorApprovalStatus.APPROVED,
          markets: [
            { countryCode: "US", isActive: true },
            { countryCode: "AE", isActive: true },
            { countryCode: "IN", isActive: true },
          ],
        },
      };

      const blockedProduct = {
        ...sampleProduct,
        id: 2,
        name: "US-Only Bottle",
        markets: [
          {
            countryCode: "US",
            price: new Prisma.Decimal("19.99"),
            currency: "USD",
            isActive: true,
            isAvailable: true,
            approvalStatus: ProductApprovalStatus.APPROVED,
            minOrderQty: 1,
          },
        ],
      };

      const prismaMock: any = {
        country: {
          findUnique: jest.fn(({ where }: any) =>
            Promise.resolve(COUNTRIES[where.code] ?? null),
          ),
        },
        ecomProduct: {
          findUnique: jest.fn(({ where }: any) =>
            Promise.resolve(where.id === 1 ? sampleProduct : blockedProduct),
          ),
          findMany: jest.fn().mockResolvedValue([sampleProduct, blockedProduct]),
          count: jest.fn().mockResolvedValue(2),
        },
      };

      const pmService = new ProductMarketService(prismaMock, {} as any);

      const usAvail = await pmService.checkProductAvailability({
        productId: 1,
        countryCode: "US",
        quantity: 2,
      });
      expect(usAvail.available).toBe(true);
      expect(usAvail.marketPrice).toBe("29.99");
      expect(usAvail.currency).toBe("USD");

      const aeAvail = await pmService.checkProductAvailability({
        productId: 1,
        countryCode: "AE",
      });
      expect(aeAvail.available).toBe(true);
      expect(aeAvail.marketPrice).toBe("110.00");
      expect(aeAvail.currency).toBe("AED");

      const inDisabled = await pmService.checkProductAvailability({
        productId: 1,
        countryCode: "IN",
      });
      expect(inDisabled.available).toBe(false);
      expect(inDisabled.reason).toBe("MARKET_NOT_AVAILABLE");

      // Customer listing filtered by country=AE shows only AE-available product #1 with AED 110
      const productsService = new EcomProductsService(
        prismaMock,
        { findNearbyZipCodes: jest.fn() } as any,
        {} as any,
        undefined,
        pmService,
      );

      const aeListing = await productsService.findAll({ country: "AE" });
      expect(aeListing.data).toHaveLength(1);
      expect(aeListing.data[0].id).toBe(1);
      expect(aeListing.data[0].displayPrice).toBe(110);
      expect(aeListing.data[0].currency).toBe("AED");
      expect((aeListing as any).countrySelected).toBe(true);

      // Listing with includeUnavailable=true displays product #2 with indicator
      const aeWithIndicators = await productsService.findAll({
        country: "AE",
        includeUnavailable: true,
      });
      expect(aeWithIndicators.data).toHaveLength(2);
      expect(aeWithIndicators.data[1].marketAvailability.available).toBe(false);
      expect(aeWithIndicators.data[1].marketAvailability.reason).toBe(
        "MARKET_NOT_AVAILABLE",
      );

      // Unselected country prompts user to select country
      const unselected = await productsService.findAll({});
      expect((unselected as any).countrySelected).toBe(false);
      expect((unselected as any).selectCountryPrompt).toBe(true);
      expect(unselected.data[0].marketAvailability.reason).toBe(
        "COUNTRY_NOT_SELECTED",
      );
    });
  });

  describe("5 & 6. Cart Stock Checks, Server-Validated Checkout & Concurrent Overselling Prevention", () => {
    it("validates stock on addItem and updateItem before checkout", async () => {
      const cartPrisma: any = {
        ecomCart: {
          findUnique: jest.fn().mockResolvedValue({
            id: 1,
            userId: 5,
            countryCode: "AE",
          }),
        },
        ecomProduct: {
          findFirst: jest.fn().mockResolvedValue({
            id: 1,
            vendorId: 10,
            stock: 3,
            hasVariants: false,
            isActive: true,
          }),
        },
        ecomCartItem: {
          findFirst: jest.fn().mockResolvedValue({
            id: 99,
            cartId: 1,
            productId: 1,
            variantId: null,
            quantity: 2,
            product: { id: 1, stock: 3, hasVariants: false, isActive: true },
            variant: null,
          }),
          update: jest.fn(),
        },
      };

      const pmMock: any = {
        checkProductAvailability: jest.fn().mockResolvedValue({
          available: true,
          reason: "AVAILABLE",
          marketPrice: "50.00",
          currency: "AED",
        }),
      };

      const cartService = new EcomCartService(cartPrisma, undefined, pmMock);

      // Cumulative add (2 in cart + 2 new = 4 > 3 stock) rejected
      await expect(
        cartService.addItem(5, { productId: 1, quantity: 2 }),
      ).rejects.toThrow(BadRequestException);

      // Direct updateItem to 5 > 3 stock rejected
      await expect(
        cartService.updateItem(5, 99, { quantity: 5 }),
      ).rejects.toThrow(BadRequestException);
    });

    it("validates country, uses server market price/currency, saves address on order, and rejects unavailable country products", async () => {
      const createdPayloads: any[] = [];

      const pmServiceMock: any = {
        checkProductAvailability: jest.fn(({ countryCode }: any) => {
          if (countryCode === "CA") {
            return Promise.resolve({
              available: false,
              reason: "MARKET_NOT_AVAILABLE",
              message: "Product is not available in CA",
              productId: 1,
            });
          }
          return Promise.resolve({
            available: true,
            reason: "AVAILABLE",
            productId: 1,
            vendorId: 10,
            marketPrice: "110.00",
            marketPriceNumber: 110,
            currency: "AED",
          });
        }),
      };

      const prismaMock: any = {
        country: {
          findUnique: jest.fn(({ where }: any) =>
            Promise.resolve(COUNTRIES[where.code] ?? null),
          ),
        },
        vendor: { findMany: jest.fn().mockResolvedValue([]) },
        zipCode: { findMany: jest.fn().mockResolvedValue([]) },
        $transaction: jest.fn(async (cb: any) =>
          cb({
            ecomProduct: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
            ecomOrder: {
              create: jest.fn((args: any) => {
                createdPayloads.push(args.data);
                return Promise.resolve({
                  id: 77,
                  ...args.data,
                  status: EcomOrderStatus.PENDING,
                  items: [],
                });
              }),
            },
            ecomCart: { findUnique: jest.fn().mockResolvedValue({ id: 1 }) },
            ecomCartItem: { deleteMany: jest.fn() },
          }),
        ),
      };

      const cartItems = [
        {
          productId: 1,
          variantId: null,
          quantity: 2,
          // Deliberately low stale basePrice to prove server uses ProductMarket AED 110.00
          product: { id: 1, name: "Swaddle", basePrice: 1, stock: 10, vendorId: 10 },
          variant: null,
        },
      ];

      const ordersService = new EcomOrdersService(
        prismaMock,
        {
          getCartWithDestination: jest.fn().mockResolvedValue({
            countryCode: "AE",
            regionCode: "DXB",
            cityName: "Dubai",
            postalCode: null,
            items: cartItems,
          }),
          getCartItems: jest.fn().mockResolvedValue(cartItems),
        } as any,
        {} as any,
        { sendVendorNewOrderEmail: jest.fn() } as any,
        { sendNotification: jest.fn() } as any,
        pmServiceMock,
      );

      // Unavailable country cannot be purchased
      await expect(
        ordersService.placeOrder(5, {
          shippingCountryCode: "CA",
          shippingZipcode: "M5V 2T6",
          shippingAddress: "100 Queen St",
        }),
      ).rejects.toThrow(BadRequestException);

      // Postal-less AE order succeeds using cart saved country & server AED 110.00 * 2 = 220.00
      const order = await ordersService.placeOrder(5, {
        shippingName: "Fatima",
        shippingAddress: "Downtown Blvd",
      });

      expect(createdPayloads[0].shippingCountryCode).toBe("AE");
      expect(createdPayloads[0].shippingCity).toBe("Dubai");
      expect(createdPayloads[0].currency).toBe("AED");
      expect(createdPayloads[0].totalAmount).toBe(220);
      expect(order.currency).toBe("AED");
    });

    it("prevents concurrent checkout overselling using atomic stock decrement", async () => {
      let dbStock = 1;

      const prismaMock: any = {
        country: {
          findUnique: jest.fn(({ where }: any) =>
            Promise.resolve(COUNTRIES[where.code] ?? null),
          ),
        },
        vendor: { findMany: jest.fn().mockResolvedValue([]) },
        zipCode: { findMany: jest.fn().mockResolvedValue([]) },
        $transaction: jest.fn(async (cb: any) =>
          cb({
            ecomProduct: {
              updateMany: jest.fn(async ({ where, data }: any) => {
                if (dbStock >= where.stock.gte) {
                  dbStock -= data.stock.decrement;
                  return { count: 1 };
                }
                return { count: 0 };
              }),
            },
            ecomOrder: {
              create: jest.fn((args: any) =>
                Promise.resolve({ id: 91, ...args.data, status: EcomOrderStatus.PENDING, items: [] }),
              ),
            },
            ecomCart: { findUnique: jest.fn().mockResolvedValue(null) },
            ecomCartItem: { deleteMany: jest.fn() },
          }),
        ),
      };

      const ordersService = new EcomOrdersService(
        prismaMock,
        {
          getCartItems: jest.fn().mockResolvedValue([
            {
              productId: 1,
              variantId: null,
              quantity: 1,
              product: { id: 1, name: "Last Item", basePrice: 25, stock: 1, vendorId: 10 },
              variant: null,
            },
          ]),
        } as any,
        {} as any,
        { sendVendorNewOrderEmail: jest.fn() } as any,
        { sendNotification: jest.fn() } as any,
        {
          checkProductAvailability: jest.fn().mockResolvedValue({
            available: true,
            reason: "AVAILABLE",
            productId: 1,
            vendorId: 10,
            marketPrice: "25.00",
            currency: "USD",
          }),
        } as any,
      );

      const results = await Promise.allSettled([
        ordersService.placeOrder(1, {
          shippingCountryCode: "US",
          shippingZipcode: "10001",
          shippingAddress: "1 Broadway",
        }),
        ordersService.placeOrder(2, {
          shippingCountryCode: "US",
          shippingZipcode: "10001",
          shippingAddress: "2 Broadway",
        }),
      ]);

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
      expect(dbStock).toBe(0);
    });
  });
});
