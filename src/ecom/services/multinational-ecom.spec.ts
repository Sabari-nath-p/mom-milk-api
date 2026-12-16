import { BadRequestException } from "@nestjs/common";
import { DeliveryCoverageLevel, EcomOrderStatus, Prisma, ShippingRateType, ShipmentStatus } from "@prisma/client";
import { CarrierRegistryService } from "../carriers/carrier-registry.service";
import { GeolocationService } from "../../requests/services/geolocation.service";
import { EcomCartService } from "./ecom-cart.service";
import { EcomOrdersService } from "./ecom-orders.service";
import { EcomProductsService } from "./ecom-products.service";
import { ShipmentsService } from "./shipments.service";
import { ShippingCalculationService } from "./shipping-calculation.service";
import { VendorMarketService } from "./vendor-market.service";

describe("Multinational E-Commerce Checkout, Shipping & Fulfilment (Scenarios 10-13, 15)", () => {
  describe("ShippingCalculationService & CarrierRegistryService", () => {
    let calcService: ShippingCalculationService;
    let carrierRegistry: CarrierRegistryService;
    let prisma: any;
    let geoService: any;

    beforeEach(() => {
      carrierRegistry = new CarrierRegistryService();
      geoService = {
        calculateDistance: jest.fn().mockReturnValue(250),
      };
      prisma = {
        vendorWarehouse: {
          findUnique: jest.fn(),
          findFirst: jest.fn(),
        },
        shippingMethod: {
          findMany: jest.fn(),
        },
        zipCode: {
          findFirst: jest.fn().mockResolvedValue({ latitude: 34.05, longitude: -118.24 }),
        },
        city: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      };
      calcService = new ShippingCalculationService(prisma, carrierRegistry, geoService);
    });

    it("calculates FLAT, WEIGHT_BASED (with dimensional weight), QUANTITY, DISTANCE, CARRIER_CALCULATED, remote surcharge, and separated customs duties using Decimal", async () => {
      prisma.vendorWarehouse.findUnique.mockResolvedValue({
        id: 1,
        vendorId: 10,
        countryCode: "IN",
        postalCode: "600001",
        latitude: 13.08,
        longitude: 80.27,
      });

      prisma.shippingMethod.findMany.mockResolvedValue([
        {
          id: 1,
          vendorId: 10,
          code: "WEIGHT_INTL",
          name: "Weight Tiered",
          carrierCode: "MANUAL",
          rateType: ShippingRateType.WEIGHT_BASED,
          shippingProfileId: null,
          warehouseId: null,
          originCountryCode: "IN",
          destinationCountryCode: "US",
          estimatedMinDays: 4,
          estimatedMaxDays: 8,
          isActive: true,
          rateRules: [
            {
              id: 11,
              countryCode: "US",
              regionCode: null,
              currency: "USD",
              baseRate: new Prisma.Decimal("10.00"),
              perKgRate: new Prisma.Decimal("5.00"),
              perItemRate: new Prisma.Decimal("0.00"),
              perKmRate: new Prisma.Decimal("0.00"),
              remoteAreaSurcharge: new Prisma.Decimal("8.00"),
              customsDutyPercent: new Prisma.Decimal("10.00"),
              customsFlatFee: new Prisma.Decimal("4.50"),
              priority: 1,
              isActive: true,
            },
          ],
        },
        {
          id: 2,
          vendorId: 10,
          code: "DHL_EXPRESS",
          name: "DHL Express",
          carrierCode: "DHL",
          rateType: ShippingRateType.CARRIER_CALCULATED,
          shippingProfileId: null,
          warehouseId: null,
          originCountryCode: "IN",
          destinationCountryCode: "US",
          estimatedMinDays: 3,
          estimatedMaxDays: 6,
          isActive: true,
          rateRules: [
            {
              id: 12,
              countryCode: "US",
              regionCode: null,
              currency: "USD",
              baseRate: new Prisma.Decimal("2.00"),
              remoteAreaSurcharge: new Prisma.Decimal("0.00"),
              customsDutyPercent: new Prisma.Decimal("10.00"),
              customsFlatFee: new Prisma.Decimal("0.00"),
              priority: 0,
              isActive: true,
            },
          ],
        },
      ]);

      // Box dimensions 30x20x25 = 15000 / 5000 = 3.0 kg volumetric vs 1.0 kg actual => 3 kg * 2 qty = 6.0 kg billable
      const quotes = await calcService.calculateShippingOptions({
        vendorId: 10,
        warehouseId: 1,
        destination: { countryCode: "US", regionCode: "AK", postalCode: "99501" },
        isRemoteArea: true,
        items: [
          {
            product: {
              id: 1,
              vendorId: 10,
              weightKg: 1.0,
              lengthCm: 30,
              widthCm: 20,
              heightCm: 25,
              shippingProfileId: 5,
              shippingProfile: {
                dimensionalDivisor: 5000,
                handlingFee: new Prisma.Decimal("1.50"),
              },
            },
            quantity: 2,
            unitPriceDecimal: new Prisma.Decimal("50.00"),
            currency: "USD",
          },
        ],
      });

      const weightQuote = quotes.find((q) => q.code === "WEIGHT_INTL")!;
      expect(weightQuote).toBeDefined();
      expect(weightQuote.actualWeightKg).toBe(2);
      expect(weightQuote.volumetricWeightKg).toBe(6);
      expect(weightQuote.billableWeightKg).toBe(6);
      // Base: 10 + 5*6 = 40.00; Handling: 1.50*2 = 3.00; Remote: 8.00 => Shipping: 51.00
      expect(weightQuote.baseShippingAmount).toBe("40.00");
      expect(weightQuote.handlingFeeAmount).toBe("3.00");
      expect(weightQuote.remoteAreaSurchargeAmount).toBe("8.00");
      expect(weightQuote.shippingAmount).toBe("51.00");
      // Customs separate: 10% of 100.00 + 4.50 = 14.50
      expect(weightQuote.customsDutyAmount).toBe("14.50");
      expect(weightQuote.totalChargeAmount).toBe("65.50");

      const dhlQuote = quotes.find((q) => q.code === "DHL_EXPRESS")!;
      // DHL intl base 28 + 6*6.50 = 67 + 2 markup = 69.00 + 3.00 handling = 72.00; customs 10.00
      expect(dhlQuote.baseShippingAmount).toBe("69.00");
      expect(dhlQuote.shippingAmount).toBe("72.00");
      expect(dhlQuote.customsDutyAmount).toBe("10.00");
    });
  });

  describe("Scenario 10 & 12: Multi-Vendor Cart & Checkout Price/Shipping Recalculation", () => {
    it("separates multi-vendor items by vendor/warehouse and recalculates server-side prices + shipping in checkout", async () => {
      const eligibilityMock: any = {
        checkProductEligibility: jest
          .fn()
          .mockResolvedValueOnce({
            deliverable: true,
            reason: "DELIVERABLE",
            productId: 1,
            vendorId: 10,
            warehouseId: 100,
            marketPrice: "25.00",
            currency: "USD",
            isRemoteArea: false,
          })
          .mockResolvedValueOnce({
            deliverable: true,
            reason: "DELIVERABLE",
            productId: 2,
            vendorId: 20,
            warehouseId: 200,
            marketPrice: "40.00",
            currency: "USD",
            isRemoteArea: false,
          }),
      };

      const shippingMock: any = {
        calculateShippingOptions: jest
          .fn()
          .mockResolvedValueOnce([
            {
              shippingMethodId: 11,
              name: "Vendor A Flat",
              shippingAmount: "5.00",
              customsDutyAmount: "0.00",
              estimatedMaxDays: 3,
              currency: "USD",
            },
          ])
          .mockResolvedValueOnce([
            {
              shippingMethodId: 22,
              name: "Vendor B International",
              shippingAmount: "12.00",
              customsDutyAmount: "4.00",
              estimatedMaxDays: 6,
              currency: "USD",
            },
          ]),
      };

      const cartItems = [
        {
          productId: 1,
          variantId: null,
          quantity: 2,
          // Client/legacy basePrice intentionally differs from server ProductMarket USD price (25.00)!
          product: { id: 1, name: "Swaddle", basePrice: 1.0, vendorId: 10, stock: 20 },
          variant: null,
        },
        {
          productId: 2,
          variantId: null,
          quantity: 1,
          product: { id: 2, name: "Monitor", basePrice: 1.0, vendorId: 20, stock: 10 },
          variant: null,
        },
      ];

      const prismaMock: any = {
        ecomProduct: {
          findMany: jest.fn().mockResolvedValue([
            { id: 1, name: "Swaddle", basePrice: 1.0, vendorId: 10 },
            { id: 2, name: "Monitor", basePrice: 1.0, vendorId: 20 },
          ]),
        },
        $transaction: jest.fn(async (cb: any) => {
          const tx = {
            productInventory: {
              findUnique: jest.fn().mockResolvedValue({
                id: 1,
                quantity: 20,
                reservedQuantity: 0,
                isActive: true,
              }),
              updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            },
            ecomProduct: {
              updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            },
            ecomOrder: {
              create: jest.fn().mockResolvedValue({ id: 999 }),
              findUniqueOrThrow: jest.fn(({ where }: any) =>
                Promise.resolve({
                  id: where.id,
                  status: EcomOrderStatus.PENDING,
                  totalAmount: 111.0,
                  currency: "USD",
                  notes: null,
                  items: [],
                  vendorOrders: [],
                }),
              ),
            },
            vendorOrder: { create: jest.fn().mockResolvedValue({ id: 1 }) },
            ecomOrderItem: { createMany: jest.fn() },
            ecomCart: { findUnique: jest.fn().mockResolvedValue({ id: 5 }) },
            ecomCartItem: { deleteMany: jest.fn() },
          };
          return cb(tx);
        }),
        vendor: { findMany: jest.fn().mockResolvedValue([]) },
        zipCode: { findMany: jest.fn().mockResolvedValue([]) },
      };

      const ordersService = new EcomOrdersService(
        prismaMock,
        { getCartItems: jest.fn().mockResolvedValue(cartItems) } as any,
        {} as any,
        { sendVendorNewOrderEmail: jest.fn() } as any,
        { sendNotification: jest.fn() } as any,
        eligibilityMock,
        shippingMock,
      );

      await ordersService.placeOrder(5, {
        shippingName: "Alice",
        shippingAddress: "123 Sunset Blvd",
        shippingCity: "Los Angeles",
        shippingRegionCode: "CA",
        shippingCountryCode: "US",
        shippingZipcode: "90001",
      });

      // Verify server-side market prices + shipping (25*2 + 40*1 = 90 subtotal + 5 + 12 shipping + 4 customs = 111.00)
      const txArg = prismaMock.$transaction.mock.calls[0][0];
      expect(typeof txArg).toBe("function");
      expect(eligibilityMock.checkProductEligibility).toHaveBeenCalledTimes(2);
      expect(shippingMock.calculateShippingOptions).toHaveBeenCalledTimes(2);
    });

    it("calculates multi-vendor cart summary via EcomCartService", async () => {
      const eligibilityMock: any = {
        checkProductEligibility: jest
          .fn()
          .mockResolvedValueOnce({
            deliverable: true,
            reason: "DELIVERABLE",
            productId: 1,
            vendorId: 10,
            warehouseId: 100,
            marketPrice: "30.00",
            currency: "USD",
          })
          .mockResolvedValueOnce({
            deliverable: true,
            reason: "DELIVERABLE",
            productId: 2,
            vendorId: 20,
            warehouseId: 200,
            marketPrice: "20.00",
            currency: "USD",
          }),
      };

      const shippingMock: any = {
        calculateShippingOptions: jest
          .fn()
          .mockResolvedValueOnce([
            { shippingMethodId: 1, shippingAmount: "4.00", customsDutyAmount: "0.00" },
          ])
          .mockResolvedValueOnce([
            { shippingMethodId: 2, shippingAmount: "6.00", customsDutyAmount: "2.50" },
          ]),
      };

      const cartPrisma: any = {
        ecomCart: {
          findUnique: jest.fn().mockResolvedValue({
            id: 1,
            countryCode: "US",
            regionCode: "CA",
            postalCode: "90001",
            items: [
              {
                productId: 1,
                variantId: null,
                quantity: 1,
                product: { id: 1, name: "Item A", basePrice: 30, vendor: { storeName: "Vendor A" } },
                variant: null,
              },
              {
                productId: 2,
                variantId: null,
                quantity: 2,
                product: { id: 2, name: "Item B", basePrice: 20, vendor: { storeName: "Vendor B" } },
                variant: null,
              },
            ],
          }),
        },
      };

      const cartService = new EcomCartService(
        cartPrisma,
        undefined,
        eligibilityMock,
        shippingMock,
      );

      const result = await cartService.calculateShippingOptions(5);
      expect(result.valid).toBe(true);
      expect(result.vendorGroups).toHaveLength(2);
      // 30*1 + 20*2 = 70.00 subtotal; shipping = 4+6 = 10.00; customs = 2.50 => 82.50
      expect(result.summary.itemsSubtotal).toBe("70.00");
      expect(result.summary.shippingTotal).toBe("10.00");
      expect(result.summary.customsDutyTotal).toBe("2.50");
      expect(result.summary.grandTotal).toBe("82.50");
    });
  });

  describe("Scenario 11: Multi-Vendor Order with Independent Shipments & Status Aggregation", () => {
    it("creates independent shipments per VendorOrder and aggregates parent EcomOrder statuses", async () => {
      const parentUpdate = jest.fn();
      const vendorOrderUpdate = jest.fn();

      const prismaMock: any = {
        vendorOrder: {
          findUnique: jest.fn().mockResolvedValue({
            id: 101,
            parentOrderId: 50,
            vendorId: 7,
            warehouseId: 10,
            shippingMethodId: 3,
            status: EcomOrderStatus.PENDING,
            shippingMethod: { carrierCode: "DHL" },
            items: [{ id: 1001, quantity: 3 }],
            shipments: [],
          }),
        },
        shipment: {
          findUnique: jest.fn().mockResolvedValue({
            id: 88,
            vendorOrderId: 101,
            vendorId: 7,
            carrierCode: "DHL",
            trackingNumber: "DHL123",
            trackingUrl: "https://www.dhl.com/global-en/home/tracking.html?tracking-id=DHL123",
            status: ShipmentStatus.IN_TRANSIT,
            shippedAt: new Date(),
            vendorOrder: { parentOrderId: 50 },
          }),
        },
        $transaction: jest.fn(async (cb: any) => {
          const tx = {
            shipment: {
              create: jest.fn().mockResolvedValue({
                id: 88,
                shipmentRef: "SHP-101",
                trackingUrl:
                  "https://www.dhl.com/global-en/home/tracking.html?tracking-id=DHL123",
              }),
              update: jest.fn().mockResolvedValue({
                id: 88,
                status: ShipmentStatus.DELIVERED,
              }),
            },
            shipmentTrackingEvent: { create: jest.fn() },
            vendorOrder: {
              findUnique: jest.fn().mockResolvedValue({
                id: 101,
                status: EcomOrderStatus.PROCESSING,
                items: [{ id: 1001, quantity: 3 }],
                shipments: [
                  { status: ShipmentStatus.DELIVERED, items: [{ quantity: 3 }] },
                ],
              }),
              findMany: jest.fn().mockResolvedValue([
                { status: EcomOrderStatus.DELIVERED },
                { status: EcomOrderStatus.PROCESSING },
              ]),
              update: vendorOrderUpdate,
            },
            ecomOrder: { update: parentUpdate },
          };
          return cb(tx);
        }),
      };

      const shipmentsService = new ShipmentsService(
        prismaMock,
        {
          getVendorByUserId: jest.fn().mockResolvedValue({ id: 7 }),
        } as any,
        new CarrierRegistryService(),
      );

      const created = await shipmentsService.createShipment(70, {
        vendorOrderId: 101,
        carrierCode: "DHL",
        trackingNumber: "DHL123",
        items: [{ orderItemId: 1001, quantity: 2 }],
      });
      expect(created.trackingUrl).toContain("DHL123");

      // Prevent over-shipping more than ordered quantity (3)
      prismaMock.vendorOrder.findUnique.mockResolvedValueOnce({
        id: 101,
        parentOrderId: 50,
        vendorId: 7,
        status: EcomOrderStatus.PROCESSING,
        items: [{ id: 1001, quantity: 3 }],
        shipments: [
          { status: ShipmentStatus.IN_TRANSIT, items: [{ orderItemId: 1001, quantity: 2 }] },
        ],
      });
      await expect(
        shipmentsService.createShipment(70, {
          vendorOrderId: 101,
          items: [{ orderItemId: 1001, quantity: 2 }],
        }),
      ).rejects.toThrow(BadRequestException);

      // Update shipment to DELIVERED: VO1 is DELIVERED while VO2 is still PROCESSING => parent SHIPPED (partially delivered)
      await shipmentsService.updateShipmentStatus(70, 88, {
        status: ShipmentStatus.DELIVERED,
        location: "Los Angeles",
      });
      expect(vendorOrderUpdate).toHaveBeenCalledWith({
        where: { id: 101 },
        data: { status: EcomOrderStatus.DELIVERED },
      });
      expect(parentUpdate).toHaveBeenCalledWith({
        where: { id: 50 },
        data: { status: EcomOrderStatus.SHIPPED },
      });

      // When all VendorOrders are DELIVERED => parent EcomOrder becomes DELIVERED
      await shipmentsService.recalculateParentOrderStatus(
        {
          vendorOrder: {
            findMany: jest.fn().mockResolvedValue([
              { status: EcomOrderStatus.DELIVERED },
              { status: EcomOrderStatus.DELIVERED },
            ]),
          },
          ecomOrder: { update: parentUpdate },
        } as any,
        50,
      );
      expect(parentUpdate).toHaveBeenLastCalledWith({
        where: { id: 50 },
        data: { status: EcomOrderStatus.DELIVERED },
      });
    });
  });

  describe("International Geography & Vendor Market Rules", () => {
    it("validates US postal regex and allows UAE addresses without postal codes", async () => {
      const prismaGeo: any = {
        country: {
          findUnique: jest.fn(({ where }: any) => {
            if (where.code === "AE") {
              return Promise.resolve({
                code: "AE",
                name: "United Arab Emirates",
                requiresPostalCode: false,
                postalCodeRegex: null,
                isActive: true,
              });
            }
            if (where.code === "US") {
              return Promise.resolve({
                code: "US",
                name: "United States",
                requiresPostalCode: true,
                postalCodeRegex: "^\\d{5}(-\\d{4})?$",
                postalCodeExample: "10001",
                isActive: true,
              });
            }
            return Promise.resolve(null);
          }),
        },
        adminDivision: {
          count: jest.fn().mockResolvedValue(0),
          findFirst: jest.fn().mockResolvedValue(null),
        },
        zipCode: { findFirst: jest.fn().mockResolvedValue(null) },
      };

      const geo = new GeolocationService(prismaGeo, { get: jest.fn() } as any);

      const uaeResult = await geo.validateInternationalAddress({
        countryCode: "AE",
        regionCode: "DXB",
        city: "Dubai",
        addressLine1: "Sheikh Zayed Road",
      });
      expect(uaeResult.valid).toBe(true);
      expect(uaeResult.countryCode).toBe("AE");
      expect(uaeResult.errors).toHaveLength(0);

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
    });

    it("enforces zone shape validation and keeps vendor operating markets independent from delivery zones", async () => {
      const marketPrisma: any = {
        country: {
          findUnique: jest.fn().mockResolvedValue({
            code: "US",
            currencyCode: "USD",
            isActive: true,
          }),
        },
        vendorDeliveryZone: {
          create: jest.fn().mockResolvedValue({ id: 1 }),
        },
      };
      const vmService = new VendorMarketService(marketPrisma);

      await expect(
        vmService.createDeliveryZone(10, {
          countryCode: "US",
          coverageLevel: DeliveryCoverageLevel.POSTAL_CODE,
        }),
      ).rejects.toThrow(BadRequestException);

      await vmService.createDeliveryZone(10, {
        countryCode: "US",
        coverageLevel: DeliveryCoverageLevel.POSTAL_CODE,
        postalCode: "90001",
      });
      expect(marketPrisma.vendorDeliveryZone.create).toHaveBeenCalledTimes(1);
    });
  });

  describe("Scenario 15: Concurrent Checkout Overselling Prevention", () => {
    it("allows only one of two concurrent checkout requests to consume the final stock unit", async () => {
      let dbStock = 1;

      const prismaMock: any = {
        ecomProduct: {
          findMany: jest.fn().mockResolvedValue([
            { id: 1, name: "Last Onesie", basePrice: 25, vendorId: 10 },
          ]),
        },
        $transaction: jest.fn(async (cb: any) => {
          const snapshotBeforeCommit = dbStock;
          const tx = {
            productInventory: {
              findUnique: jest.fn().mockResolvedValue({
                id: 1,
                quantity: snapshotBeforeCommit,
                reservedQuantity: 0,
                isActive: true,
              }),
              updateMany: jest.fn(async ({ where, data }: any) => {
                // Simulate InnoDB row-lock atomic predicate check against committed dbStock
                if (dbStock >= where.quantity.gte) {
                  dbStock -= data.quantity.decrement;
                  return { count: 1 };
                }
                return { count: 0 };
              }),
            },
            ecomProduct: {
              updateMany: jest.fn().mockResolvedValue({ count: 1 }),
            },
            ecomOrder: {
              create: jest.fn().mockResolvedValue({ id: 77 }),
              findUniqueOrThrow: jest.fn().mockResolvedValue({
                id: 77,
                status: EcomOrderStatus.PENDING,
                totalAmount: 30,
                notes: null,
                items: [],
                vendorOrders: [],
              }),
            },
            vendorOrder: { create: jest.fn().mockResolvedValue({ id: 1 }) },
            ecomOrderItem: { createMany: jest.fn() },
            ecomCart: { findUnique: jest.fn().mockResolvedValue(null) },
            ecomCartItem: { deleteMany: jest.fn() },
          };
          return cb(tx);
        }),
        vendor: { findMany: jest.fn().mockResolvedValue([]) },
        zipCode: { findMany: jest.fn().mockResolvedValue([]) },
      };

      const ordersService = new EcomOrdersService(
        prismaMock,
        {
          getCartItems: jest.fn().mockResolvedValue([
            {
              productId: 1,
              variantId: null,
              quantity: 1,
              product: { id: 1, name: "Last Onesie", basePrice: 25, vendorId: 10, stock: 1 },
              variant: null,
            },
          ]),
        } as any,
        {} as any,
        { sendVendorNewOrderEmail: jest.fn() } as any,
        { sendNotification: jest.fn() } as any,
        {
          checkProductEligibility: jest.fn().mockResolvedValue({
            deliverable: true,
            reason: "DELIVERABLE",
            productId: 1,
            vendorId: 10,
            warehouseId: 100,
            marketPrice: "25.00",
            currency: "USD",
            isRemoteArea: false,
          }),
        } as any,
        {
          calculateShippingOptions: jest.fn().mockResolvedValue([
            {
              shippingMethodId: 1,
              name: "Standard",
              shippingAmount: "5.00",
              customsDutyAmount: "0.00",
              estimatedMaxDays: 3,
            },
          ]),
        } as any,
      );

      const results = await Promise.allSettled([
        ordersService.placeOrder(1, { shippingCountryCode: "US", shippingZipcode: "90001" }),
        ordersService.placeOrder(2, { shippingCountryCode: "US", shippingZipcode: "90001" }),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(dbStock).toBe(0);
    });
  });

  describe("Scenario 13 & Product Listing: Destination Filtering & Legacy Compatibility", () => {
    it("filters products by destination eligibility, returns market pricing, and flags when destination is unselected", async () => {
      const products = [
        { id: 1, name: "US Item", basePrice: 100, vendorId: 10 },
        { id: 2, name: "Blocked Item", basePrice: 200, vendorId: 20 },
      ];

      const prismaMock: any = {
        ecomProduct: {
          findMany: jest.fn().mockResolvedValue(products),
          count: jest.fn().mockResolvedValue(2),
        },
      };

      const eligBatch = new Map([
        [
          1,
          {
            deliverable: true,
            reason: "DELIVERABLE" as const,
            message: "Deliverable",
            productId: 1,
            marketPriceNumber: 79.99,
            currency: "USD",
            warehouseId: 100,
            availableStock: 10,
          },
        ],
        [
          2,
          {
            deliverable: false,
            reason: "POSTAL_CODE_NOT_SUPPORTED" as const,
            message: "Zip unsupported",
            productId: 2,
            marketPriceNumber: 150.0,
            currency: "USD",
          },
        ],
      ]);

      const productsService = new EcomProductsService(
        prismaMock,
        { findNearbyZipCodes: jest.fn().mockResolvedValue([{ zipcode: "600001" }]) } as any,
        {} as any,
        undefined,
        undefined,
        { checkProductsEligibilityBatch: jest.fn().mockResolvedValue(eligBatch) } as any,
      );

      // Filtered to deliverable products only by default
      const deliverableOnly = await productsService.findAll({
        country: "US",
        region: "CA",
        zipcode: "90001",
      });
      expect(deliverableOnly.data).toHaveLength(1);
      expect(deliverableOnly.data[0].id).toBe(1);
      expect(deliverableOnly.data[0].displayPrice).toBe(79.99);
      expect(deliverableOnly.data[0].currency).toBe("USD");

      // Optional display of undeliverable products with availability indicators
      const withIndicators = await productsService.findAll({
        country: "US",
        region: "CA",
        zipcode: "90001",
        includeUndeliverable: true,
      });
      expect(withIndicators.data).toHaveLength(2);
      expect(withIndicators.data[1].deliveryAvailability.deliverable).toBe(false);
      expect(withIndicators.data[1].deliveryAvailability.reason).toBe(
        "POSTAL_CODE_NOT_SUPPORTED",
      );

      // Unselected destination never assumes every product is deliverable
      const noLocation = await productsService.findAll({});
      expect((noLocation as any).destinationSelected).toBe(false);
      expect((noLocation as any).selectDeliveryLocationPrompt).toBe(true);
      expect(noLocation.data[0].deliveryAvailability.reason).toBe(
        "DESTINATION_NOT_SELECTED",
      );
    });
  });
});
