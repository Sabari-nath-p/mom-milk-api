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
  MaxLength,
  IsPositive,
  ValidateNested,
} from "class-validator";
import { Type, Transform } from "class-transformer";

const trimOptionalString = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() || undefined : value;

const optionalNumberTransform = ({ value }: { value: unknown }) => {
  if (value === "" || value === null || value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? value : parsed;
};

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
    description: "Category name (optional free-text label)",
    example: "Breast Pumps",
    maxLength: 191,
  })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim() : value,
  )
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

  @ApiProperty({ example: 199.99 })
  @IsNumber()
  @IsPositive()
  basePrice: number;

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

  @ApiPropertyOptional({
    description: "Filter by category name",
    example: "Breast Pumps",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(191)
  category?: string;

  @ApiPropertyOptional({ description: "Filter by vendor ID" })
  @IsOptional()
  @IsInt()
  @Type(() => Number)
  vendorId?: number;

  @ApiPropertyOptional({
    description: "Saved user address ID to filter products by that address's country",
  })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsInt()
  addressId?: number;

  @ApiPropertyOptional({
    description: "Center zipcode / pincode for location/country filtering",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  zipcode?: string;

  @ApiPropertyOptional({
    description: "Alias for zipcode (Indian pincode support)",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  pincode?: string;

  @ApiPropertyOptional({
    description: "Optional country override (e.g. India, IN, US)",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  country?: string;

  @ApiPropertyOptional({
    description:
      "Latitude for OpenStreetMap reverse geocoding (determines country & state)",
    example: 13.0827,
  })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({
    description:
      "Longitude for OpenStreetMap reverse geocoding (determines country & state)",
    example: 80.2707,
  })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({ description: "Alias for latitude" })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional({ description: "Alias for longitude" })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  @ApiPropertyOptional({ description: "Alias for longitude" })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lon?: number;

  @ApiPropertyOptional({
    description:
      "Optional radius in km around the resolved zipcode. When omitted, products in the address country are returned.",
  })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsNumber()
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

  @ApiPropertyOptional({
    description: "Filter by category name",
    example: "Breast Pumps",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(191)
  category?: string;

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
