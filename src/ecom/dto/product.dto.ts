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
  ProductMarketInputDto,
} from "./product-market.dto";

export * from "./product-market.dto";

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
  @ApiPropertyOptional({
    example: "FEEDING",
    description:
      "Product category name/string (e.g. FEEDING, CLOTHING, Baby Care)",
  })
  @IsOptional()
  @IsString()
  @MaxLength(191)
  category?: string;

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

  @ApiPropertyOptional({ example: "IN", description: "Origin manufacturing ISO country code" })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  originCountryCode?: string;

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
}

export class UpdateProductDto extends PartialType(CreateProductDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// ─── Query Filters ────────────────────────────────────────────────────────────

const emptyToUndefined = ({ value }: { value: unknown }) =>
  value === "" || value === null ? undefined : value;

const optionalNumberTransform = ({ value }: { value: unknown }) => {
  if (value === "" || value === null || value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? value : parsed;
};

const optionalBoolTransform = ({ value }: { value: unknown }) => {
  if (value === "" || value === null || value === undefined) return undefined;
  if (value === true || value === "true" || value === "1") return true;
  if (value === false || value === "false" || value === "0") return false;
  return value;
};

export class ProductQueryDto {
  @ApiPropertyOptional({
    description: "Search by name, description, tags, brand, or category",
  })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    example: "FEEDING",
    description: "Filter by product category",
  })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  category?: string;

  @ApiPropertyOptional({ description: "Filter by vendor ID" })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsInt()
  vendorId?: number;

  @ApiPropertyOptional({ description: "Center zipcode for geo-filtering" })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  zipcode?: string;

  @ApiPropertyOptional({ example: "US", description: "Selected ISO 3166-1 alpha-2 country code" })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @Length(2, 2)
  country?: string;

  @ApiPropertyOptional({
    default: false,
    description: "Include products unavailable in the selected country with availability indicators",
  })
  @IsOptional()
  @Transform(optionalBoolTransform)
  @IsBoolean()
  includeUnavailable?: boolean;

  @ApiPropertyOptional({ description: "Filter by brand" })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  brand?: string;

  @ApiPropertyOptional({
    description: "Sort field: newest | price_asc | price_desc | rating",
  })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  sortBy?: string;

  @ApiPropertyOptional({
    description: "Radius in km (used with zipcode)",
    default: 50,
  })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
  radiusKm?: number;

  @ApiPropertyOptional({ description: "Minimum price" })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
  minPrice?: number;

  @ApiPropertyOptional({ description: "Maximum price" })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
  maxPrice?: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsInt()
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsInt()
  limit?: number;
}

// ─── Vendor "my products" query ──────────────────────────────────────────────

export class VendorProductQueryDto {
  @ApiPropertyOptional({
    description: "Search by product name, description, tags or category name",
  })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    example: "FEEDING",
    description: "Filter by product category",
  })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  category?: string;

  @ApiPropertyOptional({ description: "Filter by active status" })
  @IsOptional()
  @Transform(optionalBoolTransform)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: "Minimum base price" })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
  minPrice?: number;

  @ApiPropertyOptional({ description: "Maximum base price" })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
  maxPrice?: number;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
