import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import {
  IsString,
  IsOptional,
  IsBoolean,
  IsNumber,
  IsInt,
  IsArray,
  Min,
  Max,
  IsPositive,
  ValidateNested,
  Length,
  MaxLength,
} from "class-validator";
import { Type, Transform } from "class-transformer";
import {
  CreateProductRestrictionDto,
  ProductInventoryItemDto,
  ProductMarketInputDto,
} from "./product-market.dto";

export * from "./product-market.dto";

// ─── Category ────────────────────────────────────────────────────────────────

export class CreateCategoryDto {
  @ApiProperty({ example: "Baby Clothing" })
  @IsString()
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  imageUrl?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// ─── Product Image ────────────────────────────────────────────────────────────

export class ProductImageDto {
  @ApiProperty({ example: "https://cdn.example.com/image.jpg" })
  @IsString()
  url: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  altText?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(({ value }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  @IsBoolean()
  isPrimary?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;
}

export class AddProductImageItemDto extends ProductImageDto {
  @ApiPropertyOptional({
    description: "Optional variant ID if attaching the image to a specific variant",
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  variantId?: number;
}

export class AddProductImagesDto {
  @ApiProperty({ type: [AddProductImageItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AddProductImageItemDto)
  images: AddProductImageItemDto[];
}

export class AddVariantImagesDto {
  @ApiProperty({ type: [ProductImageDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductImageDto)
  images: ProductImageDto[];
}

// ─── Product Variant ──────────────────────────────────────────────────────────

export class CreateVariantDto {
  @ApiProperty({ example: "Red - Large" })
  @IsString()
  name: string;

  @ApiPropertyOptional({ example: "SKU-001" })
  @IsOptional()
  @IsString()
  sku?: string;

  @ApiProperty({ example: 299.99 })
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  price: number;

  @ApiProperty({ example: 10 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  stock: number;

  @ApiPropertyOptional({ example: '{"color":"Red","size":"L"}' })
  @IsOptional()
  @IsString()
  attributes?: string;

  @ApiPropertyOptional({ example: 0.45 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  weightKg?: number;

  @ApiPropertyOptional({ example: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  lengthCm?: number;

  @ApiPropertyOptional({ example: 15 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  widthCm?: number;

  @ApiPropertyOptional({ example: 8 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  heightCm?: number;

  @ApiPropertyOptional({
    type: [ProductImageDto],
    description: "Optional images specific to this variant",
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductImageDto)
  images?: ProductImageDto[];
}

export class UpdateVariantDto extends PartialType(CreateVariantDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// ─── Product ─────────────────────────────────────────────────────────────────

export class CreateProductDto {
  @ApiPropertyOptional({ description: "Category ID (optional)" })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  categoryId?: number;

  @ApiProperty({ example: "Organic Baby Onesie" })
  @IsString()
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: 199.99, description: "Default fallback base price (optional if markets are provided)" })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  basePrice?: number;

  @ApiPropertyOptional({
    default: 0,
    description: "Used when hasVariants = false",
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  stock?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  hasVariants?: boolean;

  @ApiPropertyOptional({ example: '["baby","organic","clothing"]' })
  @IsOptional()
  @IsString()
  tags?: string;

  @ApiPropertyOptional({ example: "CuddleCare" })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  brand?: string;

  @ApiPropertyOptional({ example: "CC-ONESIE-001" })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  sku?: string;

  @ApiPropertyOptional({ example: "IN", description: "Origin manufacturing/dispatch ISO country code" })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  originCountryCode?: string;

  @ApiPropertyOptional({ example: 0.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  weightKg?: number;

  @ApiPropertyOptional({ example: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  lengthCm?: number;

  @ApiPropertyOptional({ example: 18 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  widthCm?: number;

  @ApiPropertyOptional({ example: 6 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  heightCm?: number;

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
  isRestricted?: boolean;

  @ApiPropertyOptional({ description: "Reusable vendor shipping profile ID" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  shippingProfileId?: number;

  @ApiPropertyOptional({ type: [ProductImageDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductImageDto)
  images?: ProductImageDto[];

  @ApiPropertyOptional({
    type: [CreateVariantDto],
    description: "Required if hasVariants=true (each variant supports its own images)",
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateVariantDto)
  variants?: CreateVariantDto[];

  @ApiPropertyOptional({
    type: [ProductMarketInputDto],
    description: "Country-specific prices and availability markets for this master product",
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductMarketInputDto)
  markets?: ProductMarketInputDto[];

  @ApiPropertyOptional({
    type: [ProductInventoryItemDto],
    description: "Warehouse inventory entries for product/variants",
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductInventoryItemDto)
  inventories?: ProductInventoryItemDto[];

  @ApiPropertyOptional({
    type: [CreateProductRestrictionDto],
    description: "Geographic or hazmat shipping restrictions",
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateProductRestrictionDto)
  restrictions?: CreateProductRestrictionDto[];
}

export class UpdateProductDto extends PartialType(CreateProductDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// ─── Query Filters ────────────────────────────────────────────────────────────

export class ProductQueryDto {
  @ApiPropertyOptional({ description: "Search by name or description" })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: "Filter by category ID" })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  categoryId?: number;

  @ApiPropertyOptional({ description: "Filter by vendor ID" })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  vendorId?: number;

  @ApiPropertyOptional({ description: "Center zipcode for geo-filtering" })
  @IsOptional()
  @IsString()
  zipcode?: string;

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

  @ApiPropertyOptional({
    default: false,
    description: "Include undeliverable products with availability reason indicators",
  })
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  includeUndeliverable?: boolean;

  @ApiPropertyOptional({ description: "Filter by brand" })
  @IsOptional()
  @IsString()
  brand?: string;

  @ApiPropertyOptional({
    description: "Sort field: newest | price_asc | price_desc | rating",
  })
  @IsOptional()
  @IsString()
  sortBy?: string;

  @ApiPropertyOptional({
    description: "Radius in km (used with zipcode)",
    default: 50,
  })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  radiusKm?: number;

  @ApiPropertyOptional({ description: "Minimum price" })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  minPrice?: number;

  @ApiPropertyOptional({ description: "Maximum price" })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  maxPrice?: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  limit?: number;
}

// ─── Vendor "my products" query ──────────────────────────────────────────────

export class VendorProductQueryDto {
  @ApiPropertyOptional({
    description: "Search by product name, description, tags or category name",
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: "Filter by category ID" })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  categoryId?: number;

  @ApiPropertyOptional({ description: "Filter by active status" })
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  isActive?: boolean;

  @ApiPropertyOptional({ description: "Minimum base price" })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  minPrice?: number;

  @ApiPropertyOptional({ description: "Maximum base price" })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  maxPrice?: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;
}
