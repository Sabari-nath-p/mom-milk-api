import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { ProductApprovalStatus } from "@prisma/client";
import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Length,
  Min,
  ValidateNested,
} from "class-validator";

export class ProductMarketInputDto {
  @ApiProperty({ example: "US", description: "ISO 3166-1 alpha-2 country code" })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiProperty({ example: 49.99, description: "Market selling price" })
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  price: number;

  @ApiPropertyOptional({ example: 59.99 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  compareAtPrice?: number;

  @ApiPropertyOptional({
    example: "USD",
    description: "ISO 4217 currency code (defaults to country currency if omitted)",
  })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minOrderQty?: number;

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxOrderQty?: number;
}

export class UpsertProductMarketsDto {
  @ApiProperty({ type: [ProductMarketInputDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductMarketInputDto)
  markets: ProductMarketInputDto[];
}

export class UpdateProductMarketDto {
  @ApiPropertyOptional({ example: 44.99 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  price?: number;

  @ApiPropertyOptional({ example: 59.99 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  compareAtPrice?: number;

  @ApiPropertyOptional({ example: "USD" })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  minOrderQty?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxOrderQty?: number;
}

export class AdminApproveProductDto {
  @ApiProperty({ enum: ProductApprovalStatus })
  @IsEnum(ProductApprovalStatus)
  approvalStatus: ProductApprovalStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class AdminApproveProductMarketDto {
  @ApiProperty({ enum: ProductApprovalStatus })
  @IsEnum(ProductApprovalStatus)
  approvalStatus: ProductApprovalStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;
}

export class ProductCountryQueryDto {
  @ApiPropertyOptional({ example: "US", description: "Selected ISO 3166-1 alpha-2 country code" })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  country?: string;

  @ApiPropertyOptional({ description: "Optional variant ID" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  variantId?: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity?: number;
}

export class CheckAvailabilityItemDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  productId: number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  variantId?: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity?: number;
}

export class CheckAvailabilityBatchDto {
  @ApiProperty({ example: "US" })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiProperty({ type: [CheckAvailabilityItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CheckAvailabilityItemDto)
  items: CheckAvailabilityItemDto[];
}
