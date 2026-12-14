import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";

type DailyCounterField = "impressions" | "views" | "addToCarts";

@Injectable()
export class EcomAnalyticsTrackerService {
  private readonly logger = new Logger(EcomAnalyticsTrackerService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Returns today's UTC calendar date normalized to 00:00:00.000Z. */
  private getTodayUtcDate(): Date {
    const now = new Date();
    return new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
  }

  /**
   * Upsert daily rollup counter for a single product.
   */
  private async upsertDailyCounter(
    productId: number,
    vendorId: number,
    date: Date,
    field: DailyCounterField,
  ): Promise<void> {
    await this.prisma.ecomProductDailyStat.upsert({
      where: {
        productId_date: {
          productId,
          date,
        },
      },
      create: {
        productId,
        vendorId,
        date,
        [field]: 1,
      },
      update: {
        [field]: { increment: 1 },
      },
    });
  }

  /**
   * Record listing/feed impressions for a batch of products.
   * Deduplicates product IDs and swallows DB failures so catalog browsing never errors.
   */
  async recordImpressions(
    items: { id: number; vendorId: number }[],
  ): Promise<void> {
    if (!items || items.length === 0) return;

    const uniqueById = new Map<number, number>();
    for (const item of items) {
      if (item?.id && item?.vendorId) {
        uniqueById.set(item.id, item.vendorId);
      }
    }
    if (uniqueById.size === 0) return;

    const today = this.getTodayUtcDate();
    const productIds = Array.from(uniqueById.keys());

    try {
      await Promise.allSettled([
        this.prisma.ecomProduct.updateMany({
          where: { id: { in: productIds } },
          data: { impressions: { increment: 1 } },
        }),
        ...Array.from(uniqueById.entries()).map(([productId, vendorId]) =>
          this.upsertDailyCounter(productId, vendorId, today, "impressions"),
        ),
      ]);
    } catch (err) {
      this.logger.warn("Failed to record product impressions:", err);
    }
  }

  /**
   * Record a product detail view.
   */
  async recordView(productId: number, vendorId: number): Promise<void> {
    if (!productId || !vendorId) return;
    const today = this.getTodayUtcDate();

    try {
      await Promise.allSettled([
        this.prisma.ecomProduct.update({
          where: { id: productId },
          data: { views: { increment: 1 } },
        }),
        this.upsertDailyCounter(productId, vendorId, today, "views"),
      ]);
    } catch (err) {
      this.logger.warn(
        `Failed to record view for product ${productId}:`,
        err,
      );
    }
  }

  /**
   * Record an add-to-cart funnel event for a product.
   */
  async recordAddToCart(productId: number, vendorId: number): Promise<void> {
    if (!productId || !vendorId) return;
    const today = this.getTodayUtcDate();

    try {
      await Promise.allSettled([
        this.prisma.ecomProduct.update({
          where: { id: productId },
          data: { addToCartCount: { increment: 1 } },
        }),
        this.upsertDailyCounter(productId, vendorId, today, "addToCarts"),
      ]);
    } catch (err) {
      this.logger.warn(
        `Failed to record add-to-cart for product ${productId}:`,
        err,
      );
    }
  }
}
