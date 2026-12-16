import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { EcomOrderStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  VendorAnalyticsDateRangeDto,
  VendorAnalyticsGroupBy,
  VendorProductAnalyticsQueryDto,
  VendorProductDetailAnalyticsQueryDto,
  VendorProductSortBy,
  VendorSalesReportQueryDto,
} from "./dto/vendor-analytics.dto";

interface ResolvedDateRange {
  label: string;
  isAllTime: boolean;
  start: Date | null;
  end: Date | null;
  statStart: Date | null;
  statEnd: Date | null;
  previous: {
    start: Date;
    end: Date;
    statStart: Date;
    statEnd: Date;
  } | null;
}

const LOW_STOCK_THRESHOLD = 5;

@Injectable()
export class VendorAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  // ─── Endpoints ─────────────────────────────────────────────────────────────

  async getOverview(
    userId: number,
    query: VendorAnalyticsDateRangeDto = {},
  ) {
    const vendor = await this.getVendorOrThrow(userId);
    const range = this.resolveDateRange(query);
    const currency = await this.resolveCurrency(vendor.zipcode);

    const [products, currentTraffic, currentOrderItems, prevTraffic, prevOrderItems] =
      await Promise.all([
        this.prisma.ecomProduct.findMany({
          where: { vendorId: vendor.id },
          select: {
            id: true,
            stock: true,
            hasVariants: true,
            isActive: true,
            averageRating: true,
            totalReviews: true,
            impressions: true,
            views: true,
            addToCartCount: true,
            variants: {
              where: { isActive: true },
              select: { stock: true },
            },
          },
        }),
        range.isAllTime
          ? Promise.resolve(null)
          : this.aggregateDailyStats(vendor.id, range.statStart, range.statEnd),
        this.fetchVendorOrderItems(vendor.id, range.start, range.end),
        range.previous
          ? this.aggregateDailyStats(
              vendor.id,
              range.previous.statStart,
              range.previous.statEnd,
            )
          : Promise.resolve(null),
        range.previous
          ? this.fetchVendorOrderItems(
              vendor.id,
              range.previous.start,
              range.previous.end,
            )
          : Promise.resolve(null),
      ]);

    const cumulativeTraffic = products.reduce(
      (acc, p) => {
        acc.impressions += p.impressions || 0;
        acc.views += p.views || 0;
        acc.addToCarts += p.addToCartCount || 0;
        return acc;
      },
      { impressions: 0, views: 0, addToCarts: 0 },
    );

    const trafficCounts = range.isAllTime
      ? cumulativeTraffic
      : (currentTraffic ?? { impressions: 0, views: 0, addToCarts: 0 });

    const currentSales = this.summarizeOrderItems(currentOrderItems);
    const prevSales = prevOrderItems
      ? this.summarizeOrderItems(prevOrderItems)
      : null;

    const catalog = this.summarizeCatalogHealth(products);

    return {
      vendor: {
        id: vendor.id,
        storeName: vendor.storeName,
        zipcode: vendor.zipcode,
        isVerified: vendor.isVerified,
      },
      period: {
        label: range.label,
        startDate: range.start ? range.start.toISOString() : null,
        endDate: range.end ? range.end.toISOString() : null,
      },
      currency,
      traffic: {
        impressions: trafficCounts.impressions,
        views: trafficCounts.views,
        ctr: this.calcRatePercent(trafficCounts.views, trafficCounts.impressions),
        addToCarts: trafficCounts.addToCarts,
        cartRate: this.calcRatePercent(
          trafficCounts.addToCarts,
          trafficCounts.views,
        ),
        conversionRate: this.calcRatePercent(
          currentSales.activeOrders,
          trafficCounts.views,
        ),
      },
      sales: {
        totalOrders: currentSales.totalOrders,
        activeOrders: currentSales.activeOrders,
        completedOrders: currentSales.completedOrders,
        cancelledOrders: currentSales.cancelledOrders,
        unitsSold: currentSales.unitsSold,
        grossRevenue: currentSales.grossRevenue,
        cancelledRevenue: currentSales.cancelledRevenue,
        averageOrderValue: currentSales.averageOrderValue,
      },
      catalog,
      comparison: range.previous
        ? {
            impressionsChangePercent: this.calcDeltaPercent(
              trafficCounts.impressions,
              prevTraffic?.impressions ?? 0,
            ),
            viewsChangePercent: this.calcDeltaPercent(
              trafficCounts.views,
              prevTraffic?.views ?? 0,
            ),
            ordersChangePercent: this.calcDeltaPercent(
              currentSales.activeOrders,
              prevSales?.activeOrders ?? 0,
            ),
            unitsSoldChangePercent: this.calcDeltaPercent(
              currentSales.unitsSold,
              prevSales?.unitsSold ?? 0,
            ),
            revenueChangePercent: this.calcDeltaPercent(
              currentSales.grossRevenue,
              prevSales?.grossRevenue ?? 0,
            ),
          }
        : null,
    };
  }

  async getProductsAnalytics(
    userId: number,
    query: VendorProductAnalyticsQueryDto = {},
  ) {
    const vendor = await this.getVendorOrThrow(userId);
    const range = this.resolveDateRange(query);
    const currency = await this.resolveCurrency(vendor.zipcode);

    const {
      categoryId,
      search,
      isActive,
      sortBy = "revenue",
      sortOrder = "desc",
      page = 1,
      limit = 20,
    } = query;

    const term = search?.trim();
    const productWhere: any = {
      vendorId: vendor.id,
      ...(categoryId !== undefined && { categoryId }),
      ...(isActive !== undefined && { isActive }),
      ...(term && {
        OR: [
          { name: { contains: term } },
          { description: { contains: term } },
          { tags: { contains: term } },
          { variants: { some: { sku: { contains: term } } } },
        ],
      }),
    };

    const products = await this.prisma.ecomProduct.findMany({
      where: productWhere,
      include: {
        category: { select: { id: true, name: true } },
        images: {
          where: { variantId: null },
          orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
          take: 1,
        },
        variants: {
          where: { isActive: true },
          select: { id: true, stock: true },
        },
      },
    });

    if (products.length === 0) {
      return {
        currency,
        period: {
          label: range.label,
          startDate: range.start ? range.start.toISOString() : null,
          endDate: range.end ? range.end.toISOString() : null,
        },
        data: [],
        pagination: {
          currentPage: page,
          totalPages: 0,
          totalItems: 0,
          itemsPerPage: limit,
        },
      };
    }

    const productIds = products.map((p) => p.id);

    const [groupedStats, orderItems] = await Promise.all([
      range.isAllTime
        ? Promise.resolve([])
        : this.prisma.ecomProductDailyStat.groupBy({
            by: ["productId"],
            where: {
              vendorId: vendor.id,
              productId: { in: productIds },
              ...(range.statStart || range.statEnd
                ? {
                    date: {
                      ...(range.statStart && { gte: range.statStart }),
                      ...(range.statEnd && { lte: range.statEnd }),
                    },
                  }
                : {}),
            },
            _sum: {
              impressions: true,
              views: true,
              addToCarts: true,
            },
          }),
      this.fetchVendorOrderItems(
        vendor.id,
        range.start,
        range.end,
        productIds,
      ),
    ]);

    const statByProduct = new Map<
      number,
      { impressions: number; views: number; addToCarts: number }
    >();
    for (const row of groupedStats as any[]) {
      statByProduct.set(row.productId, {
        impressions: row._sum?.impressions ?? 0,
        views: row._sum?.views ?? 0,
        addToCarts: row._sum?.addToCarts ?? 0,
      });
    }

    const salesByProduct = new Map<
      number,
      { orderIds: Set<number>; unitsSold: number; revenue: number }
    >();
    for (const item of orderItems) {
      if (this.isCancelledOrRefunded(item.order?.status)) continue;
      const entry = salesByProduct.get(item.productId) ?? {
        orderIds: new Set<number>(),
        unitsSold: 0,
        revenue: 0,
      };
      entry.orderIds.add(item.orderId);
      entry.unitsSold += Number(item.quantity);
      entry.revenue += Number(item.unitPrice) * Number(item.quantity);
      salesByProduct.set(item.productId, entry);
    }

    const rows = products.map((product) => {
      const periodStats = range.isAllTime
        ? {
            impressions: product.impressions || 0,
            views: product.views || 0,
            addToCarts: product.addToCartCount || 0,
          }
        : (statByProduct.get(product.id) ?? {
            impressions: 0,
            views: 0,
            addToCarts: 0,
          });

      const sales = salesByProduct.get(product.id);
      const ordersCount = sales ? sales.orderIds.size : 0;
      const unitsSold = sales ? sales.unitsSold : 0;
      const revenue = sales ? +sales.revenue.toFixed(2) : 0;
      const stock = this.getEffectiveStock(product);

      return {
        id: product.id,
        name: product.name,
        primaryImage: product.images?.[0]?.url ?? null,
        category: product.category ?? null,
        basePrice: product.basePrice,
        hasVariants: product.hasVariants,
        variantCount: product.variants?.length ?? 0,
        stock,
        isActive: product.isActive,
        averageRating: product.averageRating ?? 0,
        totalReviews: product.totalReviews ?? 0,
        createdAt: product.createdAt,
        metrics: {
          impressions: periodStats.impressions,
          views: periodStats.views,
          ctr: this.calcRatePercent(
            periodStats.views,
            periodStats.impressions,
          ),
          addToCarts: periodStats.addToCarts,
          ordersCount,
          unitsSold,
          revenue,
          conversionRate: this.calcRatePercent(ordersCount, periodStats.views),
          totalImpressions: product.impressions || 0,
          totalViews: product.views || 0,
          totalAddToCarts: product.addToCartCount || 0,
        },
      };
    });

    this.sortProductAnalyticsRows(rows, sortBy, sortOrder);

    const totalItems = rows.length;
    const skip = (page - 1) * limit;
    const paginated = rows.slice(skip, skip + limit);

    return {
      currency,
      period: {
        label: range.label,
        startDate: range.start ? range.start.toISOString() : null,
        endDate: range.end ? range.end.toISOString() : null,
      },
      data: paginated,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(totalItems / limit),
        totalItems,
        itemsPerPage: limit,
      },
    };
  }

  async getProductAnalyticsDetail(
    userId: number,
    productId: number,
    query: VendorProductDetailAnalyticsQueryDto = {},
  ) {
    const vendor = await this.getVendorOrThrow(userId);
    const range = this.resolveDateRange(query);
    const groupBy = query.groupBy ?? "day";
    const currency = await this.resolveCurrency(vendor.zipcode);

    const product = await this.prisma.ecomProduct.findUnique({
      where: { id: productId },
      include: {
        category: { select: { id: true, name: true } },
        images: {
          where: { variantId: null },
          orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
          take: 1,
        },
        variants: {
          orderBy: { id: "asc" },
          select: {
            id: true,
            name: true,
            sku: true,
            price: true,
            stock: true,
            isActive: true,
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException("Product not found");
    }
    if (product.vendorId !== vendor.id) {
      throw new ForbiddenException("You do not own this product");
    }

    const [dailyStats, orderItems, reviews] = await Promise.all([
      this.prisma.ecomProductDailyStat.findMany({
        where: {
          productId,
          vendorId: vendor.id,
          ...(range.statStart || range.statEnd
            ? {
                date: {
                  ...(range.statStart && { gte: range.statStart }),
                  ...(range.statEnd && { lte: range.statEnd }),
                },
              }
            : {}),
        },
        orderBy: { date: "asc" },
      }),
      this.fetchVendorOrderItems(vendor.id, range.start, range.end, [productId]),
      this.prisma.ecomReview.findMany({
        where: { productId, isHidden: false },
        select: { rating: true },
      }),
    ]);

    const periodTraffic = range.isAllTime
      ? {
          impressions: product.impressions || 0,
          views: product.views || 0,
          addToCarts: product.addToCartCount || 0,
        }
      : dailyStats.reduce(
          (acc, row) => {
            acc.impressions += row.impressions || 0;
            acc.views += row.views || 0;
            acc.addToCarts += row.addToCarts || 0;
            return acc;
          },
          { impressions: 0, views: 0, addToCarts: 0 },
        );

    const periodSales = this.summarizeOrderItems(orderItems);

    // Timeline merge (traffic + sales per bucket)
    const timelineMap = new Map<
      string,
      {
        period: string;
        impressions: number;
        views: number;
        addToCarts: number;
        ordersCount: number;
        unitsSold: number;
        revenue: number;
        _orderIds: Set<number>;
      }
    >();

    const ensureBucket = (key: string) => {
      if (!timelineMap.has(key)) {
        timelineMap.set(key, {
          period: key,
          impressions: 0,
          views: 0,
          addToCarts: 0,
          ordersCount: 0,
          unitsSold: 0,
          revenue: 0,
          _orderIds: new Set<number>(),
        });
      }
      return timelineMap.get(key)!;
    };

    for (const stat of dailyStats) {
      const bucket = ensureBucket(this.getBucketKey(new Date(stat.date), groupBy));
      bucket.impressions += stat.impressions || 0;
      bucket.views += stat.views || 0;
      bucket.addToCarts += stat.addToCarts || 0;
    }

    const variantSales = new Map<
      number,
      { orderIds: Set<number>; unitsSold: number; revenue: number }
    >();

    for (const item of orderItems) {
      if (this.isCancelledOrRefunded(item.order?.status)) continue;

      const createdAt = item.order?.createdAt
        ? new Date(item.order.createdAt)
        : new Date();
      const bucket = ensureBucket(this.getBucketKey(createdAt, groupBy));
      bucket._orderIds.add(item.orderId);
      bucket.unitsSold += Number(item.quantity);
      bucket.revenue += Number(item.unitPrice) * Number(item.quantity);

      if (item.variantId) {
        const vs = variantSales.get(item.variantId) ?? {
          orderIds: new Set<number>(),
          unitsSold: 0,
          revenue: 0,
        };
        vs.orderIds.add(item.orderId);
        vs.unitsSold += Number(item.quantity);
        vs.revenue += Number(item.unitPrice) * Number(item.quantity);
        variantSales.set(item.variantId, vs);
      }
    }

    const timeline = Array.from(timelineMap.values())
      .sort((a, b) => a.period.localeCompare(b.period))
      .map(({ _orderIds, revenue, ...rest }) => ({
        ...rest,
        ordersCount: _orderIds.size,
        revenue: +revenue.toFixed(2),
      }));

    const ratingDistribution: Record<number, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
    };
    for (const rev of reviews) {
      if (rev.rating >= 1 && rev.rating <= 5) {
        ratingDistribution[rev.rating]++;
      }
    }

    return {
      currency,
      period: {
        label: range.label,
        groupBy,
        startDate: range.start ? range.start.toISOString() : null,
        endDate: range.end ? range.end.toISOString() : null,
      },
      product: {
        id: product.id,
        name: product.name,
        primaryImage: product.images?.[0]?.url ?? null,
        category: product.category ?? null,
        basePrice: product.basePrice,
        hasVariants: product.hasVariants,
        stock: this.getEffectiveStock(product),
        isActive: product.isActive,
        averageRating: product.averageRating ?? 0,
        totalReviews: product.totalReviews ?? 0,
      },
      metrics: {
        impressions: periodTraffic.impressions,
        views: periodTraffic.views,
        ctr: this.calcRatePercent(periodTraffic.views, periodTraffic.impressions),
        addToCarts: periodTraffic.addToCarts,
        ordersCount: periodSales.activeOrders,
        unitsSold: periodSales.unitsSold,
        revenue: periodSales.grossRevenue,
        conversionRate: this.calcRatePercent(
          periodSales.activeOrders,
          periodTraffic.views,
        ),
        totalImpressions: product.impressions || 0,
        totalViews: product.views || 0,
        totalAddToCarts: product.addToCartCount || 0,
      },
      ratingDistribution,
      timeline,
      variants: (product.variants || []).map((v) => {
        const vs = variantSales.get(v.id);
        return {
          variantId: v.id,
          name: v.name,
          sku: v.sku,
          price: v.price,
          stock: v.stock,
          isActive: v.isActive,
          ordersCount: vs ? vs.orderIds.size : 0,
          unitsSold: vs ? vs.unitsSold : 0,
          revenue: vs ? +vs.revenue.toFixed(2) : 0,
        };
      }),
    };
  }

  async getSalesReport(
    userId: number,
    query: VendorSalesReportQueryDto = {},
  ) {
    const vendor = await this.getVendorOrThrow(userId);
    const range = this.resolveDateRange(query);
    const groupBy = query.groupBy ?? "day";
    const currency = await this.resolveCurrency(vendor.zipcode);

    const orderItems = await this.prisma.ecomOrderItem.findMany({
      where: {
        product: {
          vendorId: vendor.id,
          ...(query.categoryId !== undefined && {
            categoryId: query.categoryId,
          }),
        },
        order: {
          ...(query.status && { status: query.status }),
          ...(range.start || range.end
            ? {
                createdAt: {
                  ...(range.start && { gte: range.start }),
                  ...(range.end && { lte: range.end }),
                },
              }
            : {}),
        },
      },
      select: {
        orderId: true,
        productId: true,
        variantId: true,
        productName: true,
        variantName: true,
        unitPrice: true,
        quantity: true,
        product: {
          select: {
            categoryId: true,
            category: { select: { id: true, name: true } },
          },
        },
        order: {
          select: {
            id: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });

    const summary = this.summarizeOrderItems(orderItems);

    const timelineMap = new Map<
      string,
      {
        period: string;
        _activeOrderIds: Set<number>;
        _cancelledOrderIds: Set<number>;
        unitsSold: number;
        revenue: number;
        cancelledAmount: number;
      }
    >();

    const statusMap = new Map<
      EcomOrderStatus,
      { status: EcomOrderStatus; _orderIds: Set<number>; units: number; amount: number }
    >();
    for (const st of Object.values(EcomOrderStatus)) {
      statusMap.set(st, {
        status: st,
        _orderIds: new Set<number>(),
        units: 0,
        amount: 0,
      });
    }

    const categoryMap = new Map<
      string,
      {
        categoryId: number | null;
        categoryName: string;
        unitsSold: number;
        revenue: number;
        _orderIds: Set<number>;
      }
    >();

    const topProductMap = new Map<
      number,
      {
        productId: number;
        productName: string;
        unitsSold: number;
        revenue: number;
        _orderIds: Set<number>;
      }
    >();

    const topVariantMap = new Map<
      number,
      {
        variantId: number;
        productId: number;
        productName: string;
        variantName: string;
        unitsSold: number;
        revenue: number;
      }
    >();

    for (const item of orderItems) {
      const orderStatus = item.order?.status as EcomOrderStatus;
      const lineAmount = Number(item.unitPrice) * Number(item.quantity);
      const qty = Number(item.quantity);
      const isCancelled = this.isCancelledOrRefunded(orderStatus);

      // Status breakdown
      const stEntry = statusMap.get(orderStatus);
      if (stEntry) {
        stEntry._orderIds.add(item.orderId);
        stEntry.units += qty;
        stEntry.amount += lineAmount;
      }

      // Timeline bucket
      const createdAt = item.order?.createdAt
        ? new Date(item.order.createdAt)
        : new Date();
      const bucketKey = this.getBucketKey(createdAt, groupBy);
      if (!timelineMap.has(bucketKey)) {
        timelineMap.set(bucketKey, {
          period: bucketKey,
          _activeOrderIds: new Set<number>(),
          _cancelledOrderIds: new Set<number>(),
          unitsSold: 0,
          revenue: 0,
          cancelledAmount: 0,
        });
      }
      const bucket = timelineMap.get(bucketKey)!;

      if (isCancelled) {
        bucket._cancelledOrderIds.add(item.orderId);
        bucket.cancelledAmount += lineAmount;
        continue;
      }

      bucket._activeOrderIds.add(item.orderId);
      bucket.unitsSold += qty;
      bucket.revenue += lineAmount;

      // Category breakdown
      const catId = item.product?.category?.id ?? null;
      const catName = item.product?.category?.name ?? "Uncategorized";
      const catKey = `${catId ?? "uncategorized"}`;
      if (!categoryMap.has(catKey)) {
        categoryMap.set(catKey, {
          categoryId: catId,
          categoryName: catName,
          unitsSold: 0,
          revenue: 0,
          _orderIds: new Set<number>(),
        });
      }
      const catEntry = categoryMap.get(catKey)!;
      catEntry.unitsSold += qty;
      catEntry.revenue += lineAmount;
      catEntry._orderIds.add(item.orderId);

      // Top products
      if (!topProductMap.has(item.productId)) {
        topProductMap.set(item.productId, {
          productId: item.productId,
          productName: item.productName,
          unitsSold: 0,
          revenue: 0,
          _orderIds: new Set<number>(),
        });
      }
      const tp = topProductMap.get(item.productId)!;
      tp.unitsSold += qty;
      tp.revenue += lineAmount;
      tp._orderIds.add(item.orderId);

      // Top variants
      if (item.variantId) {
        if (!topVariantMap.has(item.variantId)) {
          topVariantMap.set(item.variantId, {
            variantId: item.variantId,
            productId: item.productId,
            productName: item.productName,
            variantName: item.variantName ?? "Variant",
            unitsSold: 0,
            revenue: 0,
          });
        }
        const tv = topVariantMap.get(item.variantId)!;
        tv.unitsSold += qty;
        tv.revenue += lineAmount;
      }
    }

    const timeline = Array.from(timelineMap.values())
      .sort((a, b) => a.period.localeCompare(b.period))
      .map((entry) => ({
        period: entry.period,
        ordersCount: entry._activeOrderIds.size,
        unitsSold: entry.unitsSold,
        revenue: +entry.revenue.toFixed(2),
        cancelledOrders: entry._cancelledOrderIds.size,
        cancelledAmount: +entry.cancelledAmount.toFixed(2),
      }));

    const statusBreakdown = Array.from(statusMap.values()).map((st) => ({
      status: st.status,
      ordersCount: st._orderIds.size,
      units: st.units,
      amount: +st.amount.toFixed(2),
    }));

    const categoryBreakdown = Array.from(categoryMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .map((c) => ({
        categoryId: c.categoryId,
        categoryName: c.categoryName,
        ordersCount: c._orderIds.size,
        unitsSold: c.unitsSold,
        revenue: +c.revenue.toFixed(2),
        revenueSharePercent: this.calcRatePercent(
          c.revenue,
          summary.grossRevenue,
        ),
      }));

    const topProducts = Array.from(topProductMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5)
      .map((p) => ({
        productId: p.productId,
        productName: p.productName,
        ordersCount: p._orderIds.size,
        unitsSold: p.unitsSold,
        revenue: +p.revenue.toFixed(2),
      }));

    const topVariants = Array.from(topVariantMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5)
      .map((v) => ({
        ...v,
        revenue: +v.revenue.toFixed(2),
      }));

    return {
      currency,
      period: {
        label: range.label,
        groupBy,
        startDate: range.start ? range.start.toISOString() : null,
        endDate: range.end ? range.end.toISOString() : null,
      },
      summary: {
        totalOrders: summary.totalOrders,
        activeOrders: summary.activeOrders,
        completedOrders: summary.completedOrders,
        cancelledOrders: summary.cancelledOrders,
        unitsSold: summary.unitsSold,
        grossRevenue: summary.grossRevenue,
        netRevenue: summary.grossRevenue,
        cancelledOrRefundedAmount: summary.cancelledRevenue,
        averageOrderValue: summary.averageOrderValue,
      },
      timeline,
      statusBreakdown,
      categoryBreakdown,
      topProducts,
      topVariants,
    };
  }

  // ─── Private Helpers ───────────────────────────────────────────────────────

  private async getVendorOrThrow(userId: number) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { userId },
    });
    if (!vendor) {
      throw new ForbiddenException("Vendor profile not found");
    }
    return vendor;
  }

  private async resolveCurrency(
    zipcode?: string | null,
    countryCode?: string | null,
  ): Promise<{ symbol: string; code: string }> {
    if (countryCode) {
      const country = await this.prisma.country.findUnique({
        where: { code: countryCode.toUpperCase() },
        select: { currencyCode: true, currencySymbol: true },
      });
      if (country) {
        return { symbol: country.currencySymbol, code: country.currencyCode };
      }
    }
    if (!zipcode) return { symbol: "$", code: "USD" };
    const zipData = await this.prisma.zipCode.findFirst({
      where: { zipcode },
      select: { country: true, countryCode: true },
    });
    const code = zipData?.countryCode?.trim().toUpperCase();
    const country = zipData?.country?.trim().toLowerCase();
    if (code === "IN" || country === "india" || country === "in") {
      return { symbol: "₹", code: "INR" };
    }
    if (code === "AE" || country === "uae" || country === "united arab emirates") {
      return { symbol: "AED", code: "AED" };
    }
    return { symbol: "$", code: "USD" };
  }

  private resolveDateRange(
    query: VendorAnalyticsDateRangeDto,
  ): ResolvedDateRange {
    const { startDate, endDate, period } = query;

    if (startDate || endDate) {
      const end = endDate
        ? this.isDateOnlyString(endDate)
          ? this.endOfUtcDay(new Date(endDate))
          : new Date(endDate)
        : new Date();

      const start = startDate
        ? this.isDateOnlyString(startDate)
          ? this.startOfUtcDay(new Date(startDate))
          : new Date(startDate)
        : null;

      if (
        Number.isNaN(end.getTime()) ||
        (start && Number.isNaN(start.getTime()))
      ) {
        throw new BadRequestException("Invalid startDate or endDate");
      }

      if (start && start > end) {
        throw new BadRequestException("startDate cannot be after endDate");
      }

      const statEnd = this.startOfUtcDay(end);
      const statStart = start ? this.startOfUtcDay(start) : null;

      let previous: ResolvedDateRange["previous"] = null;
      if (start) {
        const spanMs = end.getTime() - start.getTime() + 1;
        const prevEnd = new Date(start.getTime() - 1);
        const prevStart = new Date(prevEnd.getTime() - spanMs + 1);
        previous = {
          start: prevStart,
          end: prevEnd,
          statStart: this.startOfUtcDay(prevStart),
          statEnd: this.startOfUtcDay(prevEnd),
        };
      }

      return {
        label: "custom",
        isAllTime: false,
        start,
        end,
        statStart,
        statEnd,
        previous,
      };
    }

    if (period === "all") {
      return {
        label: "all",
        isAllTime: true,
        start: null,
        end: null,
        statStart: null,
        statEnd: null,
        previous: null,
      };
    }

    const days = period === "7d" ? 7 : period === "90d" ? 90 : 30;
    const label = period ?? "30d";
    const end = new Date();
    const start = this.startOfUtcDay(
      new Date(end.getTime() - (days - 1) * 24 * 60 * 60 * 1000),
    );
    const prevEnd = new Date(start.getTime() - 1);
    const prevStart = this.startOfUtcDay(
      new Date(prevEnd.getTime() - (days - 1) * 24 * 60 * 60 * 1000),
    );

    return {
      label,
      isAllTime: false,
      start,
      end,
      statStart: start,
      statEnd: this.startOfUtcDay(end),
      previous: {
        start: prevStart,
        end: prevEnd,
        statStart: prevStart,
        statEnd: this.startOfUtcDay(prevEnd),
      },
    };
  }

  private isDateOnlyString(value: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
  }

  private startOfUtcDay(date: Date): Date {
    return new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
    );
  }

  private endOfUtcDay(date: Date): Date {
    return new Date(
      Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth(),
        date.getUTCDate(),
        23,
        59,
        59,
        999,
      ),
    );
  }

  private getBucketKey(date: Date, groupBy: VendorAnalyticsGroupBy): string {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, "0");
    const d = String(date.getUTCDate()).padStart(2, "0");

    if (groupBy === "month") {
      return `${y}-${m}`;
    }

    if (groupBy === "week") {
      const utcMidnight = this.startOfUtcDay(date);
      const dayOfWeek = (utcMidnight.getUTCDay() + 6) % 7; // Monday = 0
      utcMidnight.setUTCDate(utcMidnight.getUTCDate() - dayOfWeek);
      const wy = utcMidnight.getUTCFullYear();
      const wm = String(utcMidnight.getUTCMonth() + 1).padStart(2, "0");
      const wd = String(utcMidnight.getUTCDate()).padStart(2, "0");
      return `${wy}-${wm}-${wd}`;
    }

    return `${y}-${m}-${d}`;
  }

  private async aggregateDailyStats(
    vendorId: number,
    statStart: Date | null,
    statEnd: Date | null,
  ) {
    const agg = await this.prisma.ecomProductDailyStat.aggregate({
      where: {
        vendorId,
        ...(statStart || statEnd
          ? {
              date: {
                ...(statStart && { gte: statStart }),
                ...(statEnd && { lte: statEnd }),
              },
            }
          : {}),
      },
      _sum: {
        impressions: true,
        views: true,
        addToCarts: true,
      },
    });

    return {
      impressions: agg._sum?.impressions ?? 0,
      views: agg._sum?.views ?? 0,
      addToCarts: agg._sum?.addToCarts ?? 0,
    };
  }

  private fetchVendorOrderItems(
    vendorId: number,
    start: Date | null,
    end: Date | null,
    productIds?: number[],
  ) {
    return this.prisma.ecomOrderItem.findMany({
      where: {
        ...(productIds ? { productId: { in: productIds } } : {}),
        product: { vendorId },
        ...(start || end
          ? {
              order: {
                createdAt: {
                  ...(start && { gte: start }),
                  ...(end && { lte: end }),
                },
              },
            }
          : {}),
      },
      select: {
        orderId: true,
        productId: true,
        variantId: true,
        unitPrice: true,
        quantity: true,
        order: {
          select: {
            id: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });
  }

  private isCancelledOrRefunded(status?: string | null): boolean {
    return (
      status === EcomOrderStatus.CANCELLED ||
      status === EcomOrderStatus.REFUNDED
    );
  }

  private summarizeOrderItems(items: any[]) {
    const allOrderIds = new Set<number>();
    const activeOrderIds = new Set<number>();
    const completedOrderIds = new Set<number>();
    const cancelledOrderIds = new Set<number>();
    let unitsSold = 0;
    let grossRevenue = 0;
    let cancelledRevenue = 0;

    for (const item of items) {
      const status = item.order?.status;
      const lineAmount = Number(item.unitPrice) * Number(item.quantity);
      const qty = Number(item.quantity);

      allOrderIds.add(item.orderId);

      if (this.isCancelledOrRefunded(status)) {
        cancelledOrderIds.add(item.orderId);
        cancelledRevenue += lineAmount;
        continue;
      }

      activeOrderIds.add(item.orderId);
      if (status === EcomOrderStatus.DELIVERED) {
        completedOrderIds.add(item.orderId);
      }
      unitsSold += qty;
      grossRevenue += lineAmount;
    }

    const activeOrders = activeOrderIds.size;
    const roundedGross = +grossRevenue.toFixed(2);
    const averageOrderValue =
      activeOrders > 0 ? +(grossRevenue / activeOrders).toFixed(2) : 0;

    return {
      totalOrders: allOrderIds.size,
      activeOrders,
      completedOrders: completedOrderIds.size,
      cancelledOrders: cancelledOrderIds.size,
      unitsSold,
      grossRevenue: roundedGross,
      cancelledRevenue: +cancelledRevenue.toFixed(2),
      averageOrderValue,
    };
  }

  private getEffectiveStock(product: {
    hasVariants: boolean;
    stock: number;
    variants?: { stock: number }[];
  }): number {
    if (product.hasVariants) {
      return (product.variants || []).reduce(
        (sum, v) => sum + (v.stock || 0),
        0,
      );
    }
    return product.stock || 0;
  }

  private summarizeCatalogHealth(products: any[]) {
    let activeProducts = 0;
    let inactiveProducts = 0;
    let lowStockProducts = 0;
    let outOfStockProducts = 0;
    let totalReviews = 0;
    let weightedRatingSum = 0;

    for (const p of products) {
      if (p.isActive) {
        activeProducts++;
        const stock = this.getEffectiveStock(p);
        if (stock === 0) outOfStockProducts++;
        else if (stock <= LOW_STOCK_THRESHOLD) lowStockProducts++;
      } else {
        inactiveProducts++;
      }

      const revCount = p.totalReviews || 0;
      totalReviews += revCount;
      weightedRatingSum += (p.averageRating || 0) * revCount;
    }

    return {
      totalProducts: products.length,
      activeProducts,
      inactiveProducts,
      lowStockProducts,
      outOfStockProducts,
      averageRating:
        totalReviews > 0
          ? +(weightedRatingSum / totalReviews).toFixed(2)
          : 0,
      totalReviews,
    };
  }

  private sortProductAnalyticsRows(
    rows: any[],
    sortBy: VendorProductSortBy,
    sortOrder: "asc" | "desc",
  ) {
    const dir = sortOrder === "asc" ? 1 : -1;

    const getVal = (row: any): number => {
      switch (sortBy) {
        case "unitsSold":
          return row.metrics.unitsSold;
        case "orders":
          return row.metrics.ordersCount;
        case "views":
          return row.metrics.views;
        case "impressions":
          return row.metrics.impressions;
        case "conversionRate":
          return row.metrics.conversionRate;
        case "rating":
          return row.averageRating;
        case "stock":
          return row.stock;
        case "createdAt":
          return new Date(row.createdAt).getTime();
        case "revenue":
        default:
          return row.metrics.revenue;
      }
    };

    rows.sort((a, b) => (getVal(a) - getVal(b)) * dir);
  }

  private calcRatePercent(numerator: number, denominator: number): number {
    if (!denominator || denominator <= 0) return 0;
    return +((numerator / denominator) * 100).toFixed(2);
  }

  private calcDeltaPercent(current: number, previous: number): number | null {
    if (previous === 0) {
      return current === 0 ? 0 : null;
    }
    return +(((current - previous) / previous) * 100).toFixed(2);
  }
}
