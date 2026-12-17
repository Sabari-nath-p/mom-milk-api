import { ValidationPipe } from "@nestjs/common";
import { EcomOrderStatus } from "@prisma/client";
import { VendorAnalyticsService } from "../../analytics/vendor-analytics.service";
import {
  VendorProductAnalyticsQueryDto,
  VendorSalesReportQueryDto,
} from "../../analytics/dto/vendor-analytics.dto";
import { EcomProductsController } from "../controllers/ecom-products.controller";
import {
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
  VendorProductQueryDto,
} from "../dto/product.dto";
import { EcomProductsService } from "./ecom-products.service";

describe("EcomProduct String Category (EcomCategory Removal)", () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
    skipMissingProperties: true,
  });

  describe("DTO & Controller contract", () => {
    it("accepts string category, rejects legacy categoryId, and ignores empty query category", async () => {
      const createDto = await pipe.transform(
        {
          name: "Silicone Milk Collector",
          basePrice: 499,
          category: "  Breast Pumps  ",
        },
        { type: "body", metatype: CreateProductDto },
      );
      expect(createDto.category).toBe("Breast Pumps");

      await expect(
        pipe.transform(
          {
            name: "Legacy Product",
            basePrice: 100,
            categoryId: 3,
          },
          { type: "body", metatype: CreateProductDto },
        ),
      ).rejects.toThrow();

      const updateDto = await pipe.transform(
        { category: "   " },
        { type: "body", metatype: UpdateProductDto },
      );
      expect(updateDto.category).toBe("");

      const emptyProductQuery = await pipe.transform(
        { category: "   " },
        { type: "query", metatype: ProductQueryDto },
      );
      expect(emptyProductQuery.category).toBeUndefined();

      const vendorQuery = await pipe.transform(
        { category: " Feeding " },
        { type: "query", metatype: VendorProductQueryDto },
      );
      expect(vendorQuery.category).toBe("Feeding");

      const analyticsQuery = await pipe.transform(
        { category: "  Baby Care " },
        { type: "query", metatype: VendorProductAnalyticsQueryDto },
      );
      expect(analyticsQuery.category).toBe("Baby Care");

      const salesReportQuery = await pipe.transform(
        { category: "" },
        { type: "query", metatype: VendorSalesReportQueryDto },
      );
      expect(salesReportQuery.category).toBeUndefined();

      const proto = EcomProductsController.prototype as any;
      expect(proto.listCategories).toBeUndefined();
      expect(proto.createCategory).toBeUndefined();
      expect(proto.updateCategory).toBeUndefined();
      expect(proto.deleteCategory).toBeUndefined();
    });
  });

  describe("EcomProductsService", () => {
    let service: EcomProductsService;
    let prisma: any;
    let geoService: any;
    let vendorService: any;

    beforeEach(() => {
      prisma = {
        ecomProduct: {
          create: jest.fn().mockImplementation(async ({ data }) => ({
            id: 101,
            ...data,
          })),
          update: jest.fn().mockImplementation(async ({ where, data }) => ({
            id: where.id,
            ...data,
          })),
          findMany: jest.fn().mockResolvedValue([]),
          count: jest.fn().mockResolvedValue(0),
        },
      };
      geoService = {
        findNearbyZipCodes: jest.fn().mockResolvedValue([{ zipcode: "600001" }]),
      };
      vendorService = {
        getVendorByUserId: jest.fn().mockResolvedValue({
          id: 7,
          zipcode: "600001",
          isActive: true,
        }),
        ensureVendorOwnsProduct: jest.fn().mockResolvedValue({
          vendor: { id: 7 },
          product: { id: 101 },
        }),
      };

      service = new EcomProductsService(prisma, geoService, vendorService);
    });

    it("stores trimmed category string and does not include removed EcomCategory relation", async () => {
      const created = await service.create(70, {
        name: "Bottle Sterilizer",
        basePrice: 1299,
        category: "  Feeding  ",
      });

      expect(created.category).toBe("Feeding");
      const createCall = prisma.ecomProduct.create.mock.calls[0][0];
      expect(createCall.data.category).toBe("Feeding");
      expect(createCall.include.category).toBeUndefined();

      await service.update(70, 101, { category: "   " });
      expect(prisma.ecomProduct.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 101 },
          data: { category: null },
        }),
      );
    });

    it("filters and searches by category string in findAll and getMyProducts", async () => {
      await service.findAll({
        category: " Feeding ",
        search: "pump",
        page: 1,
        limit: 10,
      });

      expect(prisma.ecomProduct.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            isActive: true,
            category: "Feeding",
            OR: expect.arrayContaining([
              { category: { contains: "pump" } },
            ]),
          }),
        }),
      );

      await service.getMyProducts(70, {
        category: " Breast Pumps ",
        search: "breast",
      });

      expect(prisma.ecomProduct.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            vendorId: 7,
            category: "Breast Pumps",
            OR: expect.arrayContaining([
              { category: { contains: "breast" } },
            ]),
          }),
        }),
      );
    });
  });

  describe("VendorAnalyticsService", () => {
    it("filters products and builds sales categoryBreakdown from category strings", async () => {
      const prisma: any = {
        vendor: {
          findUnique: jest.fn().mockResolvedValue({
            id: 7,
            userId: 70,
            zipcode: "600001",
          }),
        },
        zipCode: {
          findUnique: jest.fn().mockResolvedValue({ country: "India" }),
        },
        ecomProduct: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 1,
              name: "Manual Pump",
              category: "Breast Pumps",
              basePrice: 999,
              hasVariants: false,
              stock: 10,
              isActive: true,
              averageRating: 4.5,
              totalReviews: 2,
              impressions: 20,
              views: 8,
              addToCartCount: 3,
              createdAt: new Date("2026-12-01T00:00:00Z"),
              images: [],
              variants: [],
            },
          ]),
        },
        ecomProductDailyStat: {
          groupBy: jest.fn().mockResolvedValue([]),
        },
        ecomOrderItem: {
          findMany: jest.fn().mockResolvedValue([
            {
              orderId: 501,
              productId: 1,
              variantId: null,
              productName: "Manual Pump",
              variantName: null,
              unitPrice: 999,
              quantity: 2,
              product: { category: "Breast Pumps" },
              order: {
                id: 501,
                status: EcomOrderStatus.DELIVERED,
                createdAt: new Date("2026-12-10T00:00:00Z"),
              },
            },
            {
              orderId: 502,
              productId: 2,
              variantId: null,
              productName: "Baby Blanket",
              variantName: null,
              unitPrice: 500,
              quantity: 1,
              product: { category: null },
              order: {
                id: 502,
                status: EcomOrderStatus.DELIVERED,
                createdAt: new Date("2026-12-11T00:00:00Z"),
              },
            },
          ]),
        },
      };

      const analyticsService = new VendorAnalyticsService(prisma);

      const prodAnalytics = await analyticsService.getProductsAnalytics(70, {
        category: "Breast Pumps",
      });
      expect(prodAnalytics.data).toHaveLength(1);
      expect(prodAnalytics.data[0].category).toBe("Breast Pumps");
      expect(prisma.ecomProduct.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            vendorId: 7,
            category: "Breast Pumps",
          }),
        }),
      );

      const salesReport = await analyticsService.getSalesReport(70, {
        category: "Uncategorized",
      });
      expect(prisma.ecomOrderItem.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            product: expect.objectContaining({
              vendorId: 7,
              OR: [{ category: null }, { category: "" }],
            }),
          }),
        }),
      );
      expect(salesReport.categoryBreakdown).toEqual([
        expect.objectContaining({
          category: "Breast Pumps",
          categoryName: "Breast Pumps",
          unitsSold: 2,
          revenue: 1998,
        }),
        expect.objectContaining({
          category: null,
          categoryName: "Uncategorized",
          unitsSold: 1,
          revenue: 500,
        }),
      ]);
    });
  });
});
