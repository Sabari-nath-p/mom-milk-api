import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";
import {
  BannerPlacement,
  BannerTargetType,
  UserType,
} from "@prisma/client";

const booleanTransform = ({ value }: { value: unknown }) =>
  value === "true" ? true : value === "false" ? false : value;

export class CreateBannerDto {
  @ApiProperty({ example: "New Arrivals – Organic Baby Care" })
  @IsString()
  title: string;

  @ApiPropertyOptional({ example: "Up to 25% off curated essentials" })
  @IsOptional()
  @IsString()
  subtitle?: string;

  @ApiProperty({ example: "https://cdn.example.com/banners/summer-sale.jpg" })
  @IsString()
  imageUrl: string;

  @ApiPropertyOptional({
    example: "https://cdn.example.com/banners/summer-sale-mobile.jpg",
  })
  @IsOptional()
  @IsString()
  mobileImageUrl?: string;

  @ApiPropertyOptional({
    enum: BannerPlacement,
    default: BannerPlacement.HOME,
  })
  @IsOptional()
  @IsEnum(BannerPlacement)
  placement?: BannerPlacement;

  @ApiPropertyOptional({
    enum: BannerTargetType,
    default: BannerTargetType.NONE,
  })
  @IsOptional()
  @IsEnum(BannerTargetType)
  targetType?: BannerTargetType;

  @ApiPropertyOptional({
    example: "https://momsmilk.app/promotions/summer",
    description: "External URL or in-app screen route when clicked",
  })
  @IsOptional()
  @IsString()
  actionUrl?: string;

  @ApiPropertyOptional({
    example: 12,
    description: "Optional target entity ID (product, vendor, category, or listing)",
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  targetId?: number;

  @ApiPropertyOptional({
    enum: UserType,
    description: "Optional audience restriction (omit to show to all users)",
  })
  @IsOptional()
  @IsEnum(UserType)
  targetUserType?: UserType;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(booleanTransform)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 0, description: "Lower sortOrder appears first" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @ApiPropertyOptional({ example: "2026-12-14T00:00:00.000Z" })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ example: "2026-12-31T23:59:59.000Z" })
  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class UpdateBannerDto extends PartialType(CreateBannerDto) {}

export class ToggleBannerStatusDto {
  @ApiProperty({ example: true })
  @Transform(booleanTransform)
  @IsBoolean()
  isActive: boolean;
}

export class GetAppBannersQueryDto {
  @ApiPropertyOptional({
    enum: BannerPlacement,
    description: "Screen placement filter (e.g. HOME, ECOM, MARKETPLACE)",
  })
  @IsOptional()
  @IsEnum(BannerPlacement)
  placement?: BannerPlacement;

  @ApiPropertyOptional({
    enum: UserType,
    description: "Optional userType filter to match audience-targeted banners",
  })
  @IsOptional()
  @IsEnum(UserType)
  userType?: UserType;

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({
    default: true,
    description: "Whether serving these banners auto-increments impressions",
  })
  @IsOptional()
  @Transform(booleanTransform)
  @IsBoolean()
  track?: boolean;
}

export class AdminBannerQueryDto {
  @ApiPropertyOptional({ enum: BannerPlacement })
  @IsOptional()
  @IsEnum(BannerPlacement)
  placement?: BannerPlacement;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(booleanTransform)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: "Search by title or subtitle" })
  @IsOptional()
  @IsString()
  search?: string;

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
