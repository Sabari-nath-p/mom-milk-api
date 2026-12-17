import { ValidationPipe } from "@nestjs/common";
import {
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
  VendorProductQueryDto,
} from "../dto/product.dto";
import { EcomProductsService } from "./ecom-products.service";
import { VendorAnalyticsService } from "../../analytics/vendor-analytics.service";

describe("EcomProducts & Analytics - Category String", () => {
  const validationPipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    skipMissingProperties: true,
  });

  let prisma: any;
  let geoService: any;
  let vendorService: any;
  let productsService: EcomProductsService;
  let analyticsService: VendorAnalyticsService;

  beforeEach(() => {
    prisma = {
      $transaction: jest.fn(),
      vendor: {
        findUnique: jest.fn().mockResolvedValue({
          id: 10,
          userId: 100,
          zipcode: "600001",
          primaryCountryCode: "IN",
          isActive: true,
        }),
      },
      zipCode: {
        findFirst: jest.fn().mockResolvedValue({
          country: "India",
          countryCode: "IN",
        }),
      },
      country: {
        findUnique: jest.fn().mockResolvedValue({
          currencyCode: "INR",
          currencySymbol: "₹",
        }),
      },
      ecomProduct: {
        create: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn(),
      },
      ecomProductDailyStat: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      ecomOrderItem: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    geoService = {
      findNearbyZipCodes: jest.fn().mockResolvedValue([{ zipcode: "600001" }]),
      getZipCodeCoordinates: jest.fn().mockResolvedValue({ country: "India" }),
    };

    vendorService = {
      getVendorByUserId: jest.fn().mockResolvedValue({
        id: 10,
        zipcode: "600001",
        primaryCountryCode: "IN",
        isActive: true,
      }),
      ensureVendorOwnsProduct: jest.fn().mockResolvedValue({
        vendor: { id: 10 },
        product: { id: 55, hasVariants: false },
      }),
    };

    productsService = new EcomProductsService(
      prisma,
      geoService,
      vendorService,
    );
    analyticsService = new VendorAnalyticsService(prisma);
  });

  it("validates category string on CreateProductDto, UpdateProductDto, ProductQueryDto, and VendorProductQueryDto", async () => {
    const createPayload = await validationPipe.transform(
      {
        name: "Organic Baby Bib",
        basePrice: 299,
        category: "FEEDING",
      },
      { type: "body", metatype: CreateProductDto },
    );
    expect(createPayload.category).toBe("FEEDING");

    const updatePayload = await validationPipe.transform(
      { category: "Baby Care" },
      { type: "body", metatype: UpdateProductDto },
    );
    expect(updatePayload.category).toBe("Baby Care");

    const queryPayload = await validationPipe.transform(
      { category: "FEEDING" },
      { type: "query", metatype: ProductQueryDto },
    );
    expect(queryPayload.category).toBe("FEEDING");

    const vendorQueryPayload = await validationPipe.transform(
      { category: "CLOTHING" },
      { type: "query", metatype: VendorProductQueryDto },
    );
    expect(vendorQueryPayload.category).toBe("CLOTHING");
  });

  it("stores and updates trimmed category string in EcomProductsService", async () => {
    prisma.ecomProduct.create.mockResolvedValue({
      id: 12,
      name: "Silicone Spoon",
      category: "FEEDING",
    });

    await productsService.create(100, {
      name: "Silicone Spoon",
      basePrice: 250,
      category: "  FEEDING  ",
    });

    expect(prisma.ecomProduct.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          category: "FEEDING",
        }),
      }),
    );

    prisma.$transaction.mockImplementation(async (cb: any) =>
      cb({
        ecomProduct: {
          update: jest.fn().mockResolvedValue({}),
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            id: 55,
            category: "TOYS",
          }),
        },
      }),
    );

    const updated = await productsService.update(100, 55, {
      category: "  TOYS  ",
    });
    expect(updated.category).toBe("TOYS");
  });

  it("filters by category string in findAll and getMyProducts", async () => {
    await productsService.findAll({ category: "  FEEDING  ", search: "pump" });

    expect(prisma.ecomProduct.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          category: "FEEDING",
          OR: expect.arrayContaining([{ category: { contains: "pump" } }]),
        }),
      }),
    );

    await productsService.getMyProducts(100, {
      category: "CLOTHING",
      search: "onesie",
    });

    expect(prisma.ecomProduct.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          category: "CLOTHING",
          OR: expect.arrayContaining([{ category: { contains: "onesie" } }]),
        }),
      }),
    );
  });

  it("filters and groups vendor sales report by category string", async () => {
    prisma.ecomOrderItem.findMany.mockResolvedValue([
      {
        orderId: 1,
        productId: 10,
        variantId: null,
        productName: "Milk Bottle",
        variantName: null,
        unitPrice: 500,
        quantity: 2,
        product: { category: "FEEDING" },
        order: { id: 1, status: "DELIVERED", createdAt: new Date() },
      },
      {
        orderId: 2,
        productId: 11,
        variantId: null,
        productName: "Crib Sheet",
        variantName: null,
        unitPrice: 300,
        quantity: 1,
        product: { category: null },
        order: { id: 2, status: "DELIVERED", createdAt: new Date() },
      },
    ]);

    const report = await analyticsService.getSalesReport(100, {
      category: "FEEDING",
    });

    expect(prisma.ecomOrderItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          product: expect.objectContaining({
            vendorId: 10,
            category: "FEEDING",
          }),
        }),
      }),
    );
    expect(report.categoryBreakdown).toEqual([
      expect.objectContaining({
        category: "FEEDING",
        categoryName: "FEEDING",
        unitsSold: 2,
        revenue: 1000,
      }),
      expect.objectContaining({
        category: "Uncategorized",
        categoryName: "Uncategorized",
        unitsSold: 1,
        revenue: 300,
      }),
    ]);
  });
});
