import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { EcomOrderStatus } from "@prisma/client";

const trimOptionalString = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() || undefined : value;

export type VendorAnalyticsPeriod = "7d" | "30d" | "90d" | "all";
export type VendorAnalyticsGroupBy = "day" | "week" | "month";
export type VendorProductSortBy =
  | "revenue"
  | "unitsSold"
  | "orders"
  | "views"
  | "impressions"
  | "conversionRate"
  | "rating"
  | "stock"
  | "createdAt";

export class VendorAnalyticsDateRangeDto {
  @ApiPropertyOptional({
    example: "2026-12-01",
    description: "Start date (YYYY-MM-DD or ISO 8601)",
  })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({
    example: "2026-12-14",
    description: "End date (YYYY-MM-DD or ISO 8601)",
  })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({
    enum: ["7d", "30d", "90d", "all"],
    default: "30d",
    description:
      "Preset period when startDate/endDate are not provided (defaults to 30d)",
  })
  @IsOptional()
  @IsIn(["7d", "30d", "90d", "all"])
  period?: VendorAnalyticsPeriod;
}

export class VendorProductAnalyticsQueryDto extends VendorAnalyticsDateRangeDto {
  @ApiPropertyOptional({
    description: "Filter by category name",
    example: "Breast Pumps",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(191)
  category?: string;

  @ApiPropertyOptional({ description: "Search by product name or SKU/tags" })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: "Filter by product active status" })
  @IsOptional()
  @Transform(({ value }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    enum: [
      "revenue",
      "unitsSold",
      "orders",
      "views",
      "impressions",
      "conversionRate",
      "rating",
      "stock",
      "createdAt",
    ],
    default: "revenue",
  })
  @IsOptional()
  @IsIn([
    "revenue",
    "unitsSold",
    "orders",
    "views",
    "impressions",
    "conversionRate",
    "rating",
    "stock",
    "createdAt",
  ])
  sortBy?: VendorProductSortBy = "revenue";

  @ApiPropertyOptional({ enum: ["asc", "desc"], default: "desc" })
  @IsOptional()
  @IsIn(["asc", "desc"])
  sortOrder?: "asc" | "desc" = "desc";

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}

export class VendorProductDetailAnalyticsQueryDto extends VendorAnalyticsDateRangeDto {
  @ApiPropertyOptional({ enum: ["day", "week", "month"], default: "day" })
  @IsOptional()
  @IsIn(["day", "week", "month"])
  groupBy?: VendorAnalyticsGroupBy = "day";
}

export class VendorSalesReportQueryDto extends VendorAnalyticsDateRangeDto {
  @ApiPropertyOptional({ enum: ["day", "week", "month"], default: "day" })
  @IsOptional()
  @IsIn(["day", "week", "month"])
  groupBy?: VendorAnalyticsGroupBy = "day";

  @ApiPropertyOptional({
    description: "Filter by category name",
    example: "Breast Pumps",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(191)
  category?: string;

  @ApiPropertyOptional({
    enum: EcomOrderStatus,
    description: "Filter report to a specific order status",
  })
  @IsOptional()
  @IsEnum(EcomOrderStatus)
  status?: EcomOrderStatus;
}
