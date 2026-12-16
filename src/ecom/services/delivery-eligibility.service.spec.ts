import {
  DeliveryCoverageLevel,
  ProductApprovalStatus,
  VendorApprovalStatus,
} from "@prisma/client";
import { DeliveryEligibilityService } from "./delivery-eligibility.service";

describe("DeliveryEligibilityService (Scenarios 1-9, 14)", () => {
  let service: DeliveryEligibilityService;
  let prisma: any;

  const COUNTRIES: Record<string, any> = {
    US: {
      code: "US",
      name: "United States",
      currencyCode: "USD",
      requiresPostalCode: true,
      postalCodeRegex: "^\\d{5}(-\\d{4})?$",
      isActive: true,
    },
    IN: {
      code: "IN",
      name: "India",
      currencyCode: "INR",
      requiresPostalCode: true,
      postalCodeRegex: "^\\d{6}$",
      isActive: true,
    },
    AE: {
      code: "AE",
      name: "United Arab Emirates",
      currencyCode: "AED",
      requiresPostalCode: false,
      postalCodeRegex: null,
      isActive: true,
    },
    CA: {
      code: "CA",
      name: "Canada",
      currencyCode: "CAD",
      requiresPostalCode: true,
      postalCodeRegex: "^[A-Za-z]\\d[A-Za-z][ -]?\\d[A-Za-z]\\d$",
      isActive: true,
    },
  };

  beforeEach(() => {
    prisma = {
      country: {
        findUnique: jest.fn(({ where }: any) =>
          Promise.resolve(COUNTRIES[where.code] ?? null),
        ),
      },
      ecomProduct: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
      },
      zipCode: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      city: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    service = new DeliveryEligibilityService(prisma);
  });

  function baseProduct(overrides: any = {}) {
    return {
      id: 1,
      vendorId: 10,
      isActive: true,
      approvalStatus: ProductApprovalStatus.APPROVED,
      hasVariants: false,
      stock: 50,
      weightKg: 0.5,
      shippingProfileId: null,
      shippingProfile: null,
      variants: [],
      restrictions: [],
      inventories: [
        {
          id: 1,
          warehouseId: 100,
          productId: 1,
          variantId: null,
          variantKey: 0,
          quantity: 20,
          reservedQuantity: 0,
          isActive: true,
          warehouse: {
            id: 100,
            code: "US-MAIN",
            countryCode: "US",
            isDefault: true,
            isActive: true,
          },
        },
      ],
      markets: [
        {
          countryCode: "US",
          price: 49.99,
          currency: "USD",
          isActive: true,
          isAvailable: true,
          approvalStatus: ProductApprovalStatus.APPROVED,
          minOrderQty: 1,
          maxOrderQty: null,
        },
      ],
      vendor: {
        id: 10,
        isActive: true,
        approvalStatus: VendorApprovalStatus.APPROVED,
        markets: [{ countryCode: "US", isActive: true }],
        deliveryZones: [
          {
            id: 1,
            countryCode: "US",
            coverageLevel: DeliveryCoverageLevel.COUNTRY,
            isActive: true,
            priority: 0,
          },
        ],
        deliveryExclusions: [],
        shippingMethods: [
          {
            id: 500,
            isActive: true,
            warehouseId: null,
            shippingProfileId: null,
            originCountryCode: null,
            destinationCountryCode: null,
            rateRules: [
              {
                id: 1,
                isActive: true,
                countryCode: "US",
                regionCode: null,
                maxWeightKg: 50,
              },
            ],
          },
        ],
      },
      ...overrides,
    };
  }

  it("Scenario 1: Vendor delivering nationwide in the USA", async () => {
    prisma.ecomProduct.findUnique.mockResolvedValue(baseProduct());

    const ny = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "NY", postalCode: "10001" },
    });
    expect(ny.deliverable).toBe(true);
    expect(ny.reason).toBe("DELIVERABLE");
    expect(ny.matchedCoverageLevel).toBe(DeliveryCoverageLevel.COUNTRY);
    expect(ny.currency).toBe("USD");
    expect(ny.marketPriceNumber).toBe(49.99);

    const ak = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "AK", postalCode: "99501" },
    });
    expect(ak.deliverable).toBe(true);
  });

  it("Scenario 2: Vendor delivering only to selected US states (CA & TX deliverable, NY blocked)", async () => {
    const product = baseProduct();
    product.vendor.deliveryZones = [
      {
        id: 1,
        countryCode: "US",
        coverageLevel: DeliveryCoverageLevel.REGION,
        regionCode: "CA",
        isActive: true,
        priority: 1,
      },
      {
        id: 2,
        countryCode: "US",
        coverageLevel: DeliveryCoverageLevel.REGION,
        regionCode: "TX",
        isActive: true,
        priority: 1,
      },
    ];
    prisma.ecomProduct.findUnique.mockResolvedValue(product);

    const ca = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "CA", postalCode: "90001" },
    });
    expect(ca.deliverable).toBe(true);
    expect(ca.matchedCoverageLevel).toBe(DeliveryCoverageLevel.REGION);

    const ny = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "NY", postalCode: "10001" },
    });
    expect(ny.deliverable).toBe(false);
    expect(ny.reason).toBe("REGION_NOT_COVERED");
  });

  it("Scenario 3: Vendor delivering to selected postal codes & ranges", async () => {
    const product = baseProduct();
    product.vendor.deliveryZones = [
      {
        id: 1,
        countryCode: "US",
        coverageLevel: DeliveryCoverageLevel.POSTAL_CODE,
        postalCode: "90001",
        isActive: true,
        priority: 5,
      },
      {
        id: 2,
        countryCode: "US",
        coverageLevel: DeliveryCoverageLevel.POSTAL_RANGE,
        postalCodeStart: "90200",
        postalCodeEnd: "90299",
        isActive: true,
        priority: 2,
      },
    ];
    prisma.ecomProduct.findUnique.mockResolvedValue(product);

    const exact = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "CA", postalCode: "90001" },
    });
    expect(exact.deliverable).toBe(true);
    expect(exact.matchedCoverageLevel).toBe(DeliveryCoverageLevel.POSTAL_CODE);

    const inRange = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "CA", postalCode: "90210" },
    });
    expect(inRange.deliverable).toBe(true);
    expect(inRange.matchedCoverageLevel).toBe(DeliveryCoverageLevel.POSTAL_RANGE);

    const unsupported = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "CA", postalCode: "94105" },
    });
    expect(unsupported.deliverable).toBe(false);
    expect(unsupported.reason).toBe("POSTAL_CODE_NOT_SUPPORTED");

    const missingZip = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "CA" },
    });
    expect(missingZip.deliverable).toBe(false);
    expect(missingZip.reason).toBe("POSTAL_CODE_REQUIRED");
  });

  it("Scenario 4: Specific postal-code and region exclusions override broader coverage", async () => {
    const product = baseProduct();
    product.vendor.deliveryExclusions = [
      {
        id: 1,
        countryCode: "US",
        coverageLevel: DeliveryCoverageLevel.POSTAL_CODE,
        postalCode: "90009",
        reason: "PO Box / restricted metro zone",
        isActive: true,
      },
      {
        id: 2,
        countryCode: "US",
        coverageLevel: DeliveryCoverageLevel.REGION,
        regionCode: "HI",
        reason: "Hawaii air surcharge unavailable",
        isActive: true,
      },
    ];
    prisma.ecomProduct.findUnique.mockResolvedValue(product);

    const excludedZip = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "CA", postalCode: "90009" },
    });
    expect(excludedZip.deliverable).toBe(false);
    expect(excludedZip.reason).toBe("EXCLUDED_BY_RULE");

    const excludedState = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "HI", postalCode: "96801" },
    });
    expect(excludedState.deliverable).toBe(false);
    expect(excludedState.reason).toBe("EXCLUDED_BY_RULE");

    const allowedZip = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "CA", postalCode: "90001" },
    });
    expect(allowedZip.deliverable).toBe(true);
  });

  it("Scenario 5: Indian vendor shipping internationally to US and AE", async () => {
    const product = baseProduct({
      originCountryCode: "IN",
      inventories: [
        {
          id: 5,
          warehouseId: 201,
          productId: 1,
          variantId: null,
          variantKey: 0,
          quantity: 100,
          reservedQuantity: 5,
          isActive: true,
          warehouse: {
            id: 201,
            code: "IN-MAA-01",
            countryCode: "IN",
            isDefault: true,
            isActive: true,
          },
        },
      ],
      markets: [
        {
          countryCode: "IN",
          price: 2499,
          currency: "INR",
          isActive: true,
          isAvailable: true,
          approvalStatus: ProductApprovalStatus.APPROVED,
          minOrderQty: 1,
        },
        {
          countryCode: "US",
          price: 39.5,
          currency: "USD",
          isActive: true,
          isAvailable: true,
          approvalStatus: ProductApprovalStatus.APPROVED,
          minOrderQty: 1,
        },
        {
          countryCode: "AE",
          price: 145,
          currency: "AED",
          isActive: true,
          isAvailable: true,
          approvalStatus: ProductApprovalStatus.APPROVED,
          minOrderQty: 1,
        },
      ],
      vendor: {
        id: 22,
        isActive: true,
        approvalStatus: VendorApprovalStatus.APPROVED,
        markets: [
          { countryCode: "IN", isActive: true },
          { countryCode: "US", isActive: true },
          { countryCode: "AE", isActive: true },
        ],
        deliveryZones: [
          {
            id: 1,
            countryCode: "US",
            coverageLevel: DeliveryCoverageLevel.COUNTRY,
            isActive: true,
          },
          {
            id: 2,
            countryCode: "AE",
            coverageLevel: DeliveryCoverageLevel.CITY,
            cityName: "Dubai",
            isActive: true,
          },
        ],
        deliveryExclusions: [],
        shippingMethods: [
          {
            id: 700,
            isActive: true,
            warehouseId: null,
            shippingProfileId: null,
            originCountryCode: "IN",
            destinationCountryCode: null,
            rateRules: [{ id: 1, isActive: true, countryCode: null, regionCode: null }],
          },
        ],
      },
    });
    prisma.ecomProduct.findUnique.mockResolvedValue(product);

    const toUS = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "NY", postalCode: "10001" },
    });
    expect(toUS.deliverable).toBe(true);
    expect(toUS.warehouseCountryCode).toBe("IN");
    expect(toUS.currency).toBe("USD");
    expect(toUS.marketPriceNumber).toBe(39.5);
  });

  it("Scenario 6: UAE vendor serving countries without postal codes", async () => {
    const product = baseProduct({
      markets: [
        {
          countryCode: "AE",
          price: 180,
          currency: "AED",
          isActive: true,
          isAvailable: true,
          approvalStatus: ProductApprovalStatus.APPROVED,
          minOrderQty: 1,
        },
      ],
      inventories: [
        {
          id: 9,
          warehouseId: 301,
          productId: 1,
          variantId: null,
          variantKey: 0,
          quantity: 12,
          reservedQuantity: 0,
          isActive: true,
          warehouse: {
            id: 301,
            code: "AE-DXB-01",
            countryCode: "AE",
            isDefault: true,
            isActive: true,
          },
        },
      ],
      vendor: {
        id: 30,
        isActive: true,
        approvalStatus: VendorApprovalStatus.APPROVED,
        markets: [{ countryCode: "AE", isActive: true }],
        deliveryZones: [
          {
            id: 1,
            countryCode: "AE",
            coverageLevel: DeliveryCoverageLevel.CITY,
            cityName: "Dubai",
            isActive: true,
          },
        ],
        deliveryExclusions: [],
        shippingMethods: [
          {
            id: 710,
            isActive: true,
            warehouseId: null,
            shippingProfileId: null,
            originCountryCode: "AE",
            destinationCountryCode: "AE",
            rateRules: [{ id: 1, isActive: true, countryCode: "AE", regionCode: null }],
          },
        ],
      },
    });
    prisma.ecomProduct.findUnique.mockResolvedValue(product);

    const dubaiNoPostal = await service.checkProductEligibility({
      productId: 1,
      requireFullAddress: true,
      destination: { countryCode: "AE", regionCode: "DXB", cityName: "Dubai" },
    });
    expect(dubaiNoPostal.deliverable).toBe(true);
    expect(dubaiNoPostal.matchedCoverageLevel).toBe(DeliveryCoverageLevel.CITY);
    expect(dubaiNoPostal.currency).toBe("AED");

    const abuDhabi = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "AE", regionCode: "AUH", cityName: "Abu Dhabi" },
    });
    expect(abuDhabi.deliverable).toBe(false);
    expect(abuDhabi.reason).toBe("CITY_NOT_COVERED");
  });

  it("Scenario 7: Product available in one country (US) but not another (CA)", async () => {
    const product = baseProduct();
    product.vendor.markets.push({ countryCode: "CA", isActive: true });
    product.vendor.deliveryZones.push({
      id: 2,
      countryCode: "CA",
      coverageLevel: DeliveryCoverageLevel.COUNTRY,
      isActive: true,
    });
    prisma.ecomProduct.findUnique.mockResolvedValue(product);

    const inUS = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", postalCode: "10001" },
    });
    expect(inUS.deliverable).toBe(true);

    const inCA = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "CA", postalCode: "M5V 2T6" },
    });
    expect(inCA.deliverable).toBe(false);
    expect(inCA.reason).toBe("MARKET_NOT_AVAILABLE");
  });

  it("Scenario 8: Product available in market but restricted at destination", async () => {
    const product = baseProduct({
      restrictions: [
        {
          id: 1,
          countryCode: "US",
          regionCode: "CA",
          restrictionType: "REGULATORY",
          reason: "Prop 65 shipping restriction for California",
          isActive: true,
        },
      ],
    });
    prisma.ecomProduct.findUnique.mockResolvedValue(product);

    const ca = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "CA", postalCode: "90001" },
    });
    expect(ca.deliverable).toBe(false);
    expect(ca.reason).toBe("PRODUCT_RESTRICTED");

    const tx = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", regionCode: "TX", postalCode: "73301" },
    });
    expect(tx.deliverable).toBe(true);
  });

  it("Scenario 9: Out of stock in Warehouse 1, available in Warehouse 2", async () => {
    const product = baseProduct({
      inventories: [
        {
          id: 1,
          warehouseId: 100,
          productId: 1,
          variantId: null,
          variantKey: 0,
          quantity: 2,
          reservedQuantity: 2, // 0 available!
          isActive: true,
          warehouse: {
            id: 100,
            code: "US-EAST",
            countryCode: "US",
            isDefault: true,
            isActive: true,
          },
        },
        {
          id: 2,
          warehouseId: 101,
          productId: 1,
          variantId: null,
          variantKey: 0,
          quantity: 15,
          reservedQuantity: 5, // 10 available!
          isActive: true,
          warehouse: {
            id: 101,
            code: "US-WEST",
            countryCode: "US",
            isDefault: false,
            isActive: true,
          },
        },
      ],
    });
    prisma.ecomProduct.findUnique.mockResolvedValue(product);

    const res = await service.checkProductEligibility({
      productId: 1,
      quantity: 3,
      destination: { countryCode: "US", regionCode: "CA", postalCode: "90001" },
    });
    expect(res.deliverable).toBe(true);
    expect(res.warehouseId).toBe(101);
    expect(res.warehouseCode).toBe("US-WEST");
    expect(res.availableStock).toBe(10);
  });

  it("Scenario 14: Invalid or unsupported destination addresses", async () => {
    prisma.ecomProduct.findUnique.mockResolvedValue(baseProduct());

    const noDest = await service.checkProductEligibility({
      productId: 1,
      destination: {},
    });
    expect(noDest.deliverable).toBe(false);
    expect(noDest.reason).toBe("DESTINATION_NOT_SELECTED");

    const unsupported = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "ZZ" },
    });
    expect(unsupported.deliverable).toBe(false);
    expect(unsupported.reason).toBe("INVALID_DESTINATION");

    const malformedZip = await service.checkProductEligibility({
      productId: 1,
      destination: { countryCode: "US", postalCode: "ABCDE" },
    });
    expect(malformedZip.deliverable).toBe(false);
    expect(malformedZip.reason).toBe("INVALID_DESTINATION");

    const missingZipOnCheckout = await service.checkProductEligibility({
      productId: 1,
      requireFullAddress: true,
      destination: { countryCode: "US", regionCode: "CA" },
    });
    expect(missingZipOnCheckout.deliverable).toBe(false);
    expect(missingZipOnCheckout.reason).toBe("POSTAL_CODE_REQUIRED");
  });
});
