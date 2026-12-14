import { EcomAnalyticsTrackerService } from "./ecom-analytics-tracker.service";
import { EcomProductsService } from "./ecom-products.service";

const flushPromises = () => new Promise((resolve) => setImmediate(resolve));

describe("EcomAnalyticsTrackerService & EcomProductsService hooks", () => {
  let tracker: EcomAnalyticsTrackerService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      ecomProduct: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        update: jest.fn().mockResolvedValue({}),
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
      },
      ecomProductDailyStat: {
        upsert: jest.fn().mockResolvedValue({}),
      },
    };

    tracker = new EcomAnalyticsTrackerService(prisma);
  });

  it("deduplicates product IDs and records impressions and daily stats", async () => {
    await tracker.recordImpressions([
      { id: 1, vendorId: 10 },
      { id: 2, vendorId: 10 },
      { id: 1, vendorId: 10 },
    ]);

    expect(prisma.ecomProduct.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [1, 2] } },
      data: { impressions: { increment: 1 } },
    });
    expect(prisma.ecomProductDailyStat.upsert).toHaveBeenCalledTimes(2);
  });

  it("records views in findOne and impressions in findAll, without tracking impressions in getMyProducts", async () => {
    const geoService: any = { findNearbyZipCodes: jest.fn() };
    const vendorService: any = {
      getVendorByUserId: jest.fn().mockResolvedValue({ id: 10, zipcode: "600001" }),
    };

    const productsService = new EcomProductsService(
      prisma,
      geoService,
      vendorService,
      tracker,
    );

    prisma.ecomProduct.findUnique.mockResolvedValue({
      id: 5,
      vendorId: 10,
      isActive: true,
    });
    await productsService.findOne(5);
    await flushPromises();

    expect(prisma.ecomProduct.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { views: { increment: 1 } },
    });

    prisma.ecomProduct.findMany.mockResolvedValue([
      { id: 5, vendorId: 10 },
      { id: 6, vendorId: 11 },
    ]);
    prisma.ecomProduct.count.mockResolvedValue(2);

    await productsService.findAll({ page: 1, limit: 20 });
    await flushPromises();
    expect(prisma.ecomProduct.updateMany).toHaveBeenCalledTimes(1);

    jest.clearAllMocks();
    prisma.ecomProduct.findMany.mockResolvedValue([{ id: 5, vendorId: 10 }]);
    prisma.ecomProduct.count.mockResolvedValue(1);

    await productsService.getMyProducts(1, {});
    await flushPromises();
    expect(prisma.ecomProduct.updateMany).not.toHaveBeenCalled();
  });
});
