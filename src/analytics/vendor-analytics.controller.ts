import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { VendorGuard } from "../auth/guards/vendor.guard";
import { VendorAnalyticsService } from "./vendor-analytics.service";
import {
  VendorAnalyticsDateRangeDto,
  VendorProductAnalyticsQueryDto,
  VendorProductDetailAnalyticsQueryDto,
  VendorSalesReportQueryDto,
} from "./dto/vendor-analytics.dto";

@ApiTags("Analytics / Vendor")
@Controller("analytics/vendor")
@UseGuards(JwtAuthGuard, VendorGuard)
@ApiBearerAuth()
export class VendorAnalyticsController {
  constructor(
    private readonly vendorAnalyticsService: VendorAnalyticsService,
  ) {}

  @Get("overview")
  @ApiOperation({
    summary: "[Vendor] Get store overview analytics & KPI summary",
    description:
      "Returns vendor impressions, product views, CTR, add-to-cart rate, conversion rate, sales totals, catalog stock health, ratings, and previous-period comparison deltas.",
  })
  getOverview(@Request() req, @Query() query: VendorAnalyticsDateRangeDto) {
    return this.vendorAnalyticsService.getOverview(req.user.id, query);
  }

  @Get("products")
  @ApiOperation({
    summary: "[Vendor] Get per-product performance analytics",
    description:
      "Lists all products sold by the vendor with impressions, views, CTR, add-to-cart counts, orders, units sold, revenue, conversion rate, stock, and ratings.",
  })
  getProductsAnalytics(
    @Request() req,
    @Query() query: VendorProductAnalyticsQueryDto,
  ) {
    return this.vendorAnalyticsService.getProductsAnalytics(req.user.id, query);
  }

  @Get("products/:productId")
  @ApiOperation({
    summary: "[Vendor] Get detailed analytics for a single product",
    description:
      "Returns traffic/sales KPIs, daily/weekly/monthly timeline, rating distribution, and variant-level sales & stock breakdown for a product owned by the vendor.",
  })
  @ApiParam({ name: "productId", type: Number })
  getProductAnalyticsDetail(
    @Request() req,
    @Param("productId", ParseIntPipe) productId: number,
    @Query() query: VendorProductDetailAnalyticsQueryDto,
  ) {
    return this.vendorAnalyticsService.getProductAnalyticsDetail(
      req.user.id,
      productId,
      query,
    );
  }

  @Get("sales-report")
  @ApiOperation({
    summary: "[Vendor] Get vendor sales report & revenue breakdown",
    description:
      "Returns revenue summary, time-series chart data (day/week/month), order status breakdown, category share, and top-performing products and variants.",
  })
  getSalesReport(@Request() req, @Query() query: VendorSalesReportQueryDto) {
    return this.vendorAnalyticsService.getSalesReport(req.user.id, query);
  }
}
