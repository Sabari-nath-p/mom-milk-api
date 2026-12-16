import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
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
  MaxLength,
  Min,
  MinLength,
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

export class ProductInventoryItemDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  warehouseId: number;

  @ApiPropertyOptional({ description: "Optional variant ID for variant-level stock" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  variantId?: number;

  @ApiPropertyOptional({ description: "Optional variant SKU when associating during product creation" })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  variantSku?: string;

  @ApiPropertyOptional({ example: "WH-SKU-001" })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  sku?: string;

  @ApiProperty({ example: 50 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  quantity: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  reservedQuantity?: number;

  @ApiPropertyOptional({ default: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  lowStockThreshold?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpsertProductInventoriesDto {
  @ApiProperty({ type: [ProductInventoryItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductInventoryItemDto)
  inventories: ProductInventoryItemDto[];
}

export class CreateShippingProfileDto {
  @ApiProperty({ example: "Standard Baby Bottle Package" })
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({ example: "Fragile insulated parcel with standard dimensional divisor" })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @ApiPropertyOptional({ example: 0.75 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  defaultWeightKg?: number;

  @ApiPropertyOptional({ example: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  defaultLengthCm?: number;

  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  defaultWidthCm?: number;

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  defaultHeightCm?: number;

  @ApiPropertyOptional({ default: 5000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  dimensionalDivisor?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isFragile?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isOversized?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresColdChain?: boolean;

  @ApiPropertyOptional({ example: "CLASS-9" })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  hazmatClass?: string;

  @ApiPropertyOptional({ example: 2.5, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  handlingFee?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateShippingProfileDto extends PartialType(CreateShippingProfileDto) {}

export class AssignShippingProfileDto {
  @ApiPropertyOptional({ example: 1, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  shippingProfileId?: number | null;
}

export class CreateProductRestrictionDto {
  @ApiProperty({ example: "AE" })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiPropertyOptional({ example: "DXB" })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  regionCode?: string;

  @ApiPropertyOptional({ example: "Dubai" })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  cityName?: string;

  @ApiPropertyOptional({ example: "99950" })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  postalCode?: string;

  @ApiPropertyOptional({ default: "RESTRICTED", example: "HAZMAT" })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  restrictionType?: string;

  @ApiPropertyOptional({ example: "Lithium battery air-cargo restriction" })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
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

export class ProductDestinationQueryDto {
  @ApiPropertyOptional({ example: "US", description: "Destination ISO 3166-1 alpha-2 country code" })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  country?: string;

  @ApiPropertyOptional({ example: "CA", description: "Destination state / region / emirate code" })
  @IsOptional()
  @IsString()
  region?: string;

  @ApiPropertyOptional({ example: "Los Angeles", description: "Destination city or locality" })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ example: "90001", description: "Destination zipcode / postal code" })
  @IsOptional()
  @IsString()
  zipcode?: string;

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

export class CheckEligibilityItemDto {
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

export class CheckEligibilityBatchDto {
  @ApiProperty({ example: "US" })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiPropertyOptional({ example: "CA" })
  @IsOptional()
  @IsString()
  regionCode?: string;

  @ApiPropertyOptional({ example: "Los Angeles" })
  @IsOptional()
  @IsString()
  cityName?: string;

  @ApiPropertyOptional({ example: "90001" })
  @IsOptional()
  @IsString()
  postalCode?: string;

  @ApiProperty({ type: [CheckEligibilityItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CheckEligibilityItemDto)
  items: CheckEligibilityItemDto[];
}
