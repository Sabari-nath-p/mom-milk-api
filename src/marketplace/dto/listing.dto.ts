import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import {
  IsString,
  IsOptional,
  IsNumber,
  IsEnum,
  IsPositive,
  IsArray,
  IsInt,
  ValidateNested,
  IsBoolean,
  IsDateString,
  Min,
  Max,
  MaxLength,
} from "class-validator";
import { Transform, Type } from "class-transformer";
import {
  MarketplaceCategory,
  MarketplaceCondition,
  MarketplaceListingStatus,
} from "@prisma/client";

// ─── Images ──────────────────────────────────────────────────────────────────

export class MarketplaceImageDto {
  @ApiProperty({ example: "https://cdn.example.com/cradle.jpg" })
  @IsString()
  url: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => {
    if (value === "true") return true;
    if (value === "false") return false;
    return value;
  })
  @IsBoolean()
  isPrimary?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;
}

const decimalTransform = ({ value }: { value: unknown }) => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return NaN;
    const parsed = Number(trimmed);
    return Number.isNaN(parsed) ? value : parsed;
  }
  return value;
};

const optionalDecimalTransform = ({ value }: { value: unknown }) => {
  if (value === "" || value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    return Number.isNaN(parsed) ? value : parsed;
  }
  return value;
};

const trimUpperOptional = ({ value }: { value: unknown }) => {
  if (value === "" || value === null || value === undefined) return undefined;
  return typeof value === "string" ? value.trim().toUpperCase() || undefined : value;
};

// ─── Create / Update ──────────────────────────────────────────────────────────

export class CreateListingDto {
  @ApiProperty({ example: "Wooden Baby Cradle - Barely Used" })
  @IsString()
  title: string;

  @ApiPropertyOptional({
    example: "Beautiful wooden cradle, used for 3 months...",
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({
    example: 1499.99,
    description: "Listing price (supports decimal values up to currency precision)",
  })
  @Transform(decimalTransform)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 3 })
  @Min(0)
  price: number;

  @ApiPropertyOptional({
    example: "INR",
    description:
      "ISO 4217 currency code (optional — auto-resolved from country/zipcode/selected address if omitted)",
  })
  @IsOptional()
  @Transform(trimUpperOptional)
  @IsString()
  @MaxLength(3)
  currency?: string;

  @ApiPropertyOptional({
    example: "INR",
    description: "Alias for currency (ISO 4217 currency code)",
  })
  @IsOptional()
  @Transform(trimUpperOptional)
  @IsString()
  @MaxLength(3)
  currencyCode?: string;

  @ApiPropertyOptional({
    example: "India",
    description: "Optional seller country used to resolve matching currency",
  })
  @IsOptional()
  @IsString()
  country?: string;

  @ApiPropertyOptional({ example: 500, description: "Quantity in mls (e.g. for milk)" })
  @IsOptional()
  @Transform(optionalDecimalTransform)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  quantity?: number;

  @ApiProperty({ enum: MarketplaceCategory })
  @IsEnum(MarketplaceCategory)
  category: MarketplaceCategory;

  @ApiPropertyOptional({ example: false, description: "If true, the price will be forced to 0" })
  @IsOptional()
  @IsBoolean()
  isDonation?: boolean;

  @ApiPropertyOptional({ example: false, description: "Whether the listing is featured" })
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  @ApiProperty({ enum: MarketplaceCondition })
  @IsEnum(MarketplaceCondition)
  condition: MarketplaceCondition;

  @ApiProperty({ example: "600001", description: "Seller location zipcode" })
  @IsString()
  zipcode: string;

  @ApiPropertyOptional({ example: "Chennai, Tamil Nadu" })
  @IsOptional()
  @IsString()
  placeName?: string;

  @ApiPropertyOptional({ type: [MarketplaceImageDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MarketplaceImageDto)
  images?: MarketplaceImageDto[];

  @ApiPropertyOptional({ example: 6, description: "Age of the donor baby in months" })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  donorBabyAge?: number;

  // ─── Optional product detail fields ────────────────────────────────────────

  @ApiPropertyOptional({
    example: 2999.5,
    description: "Original / retail price (supports decimal values up to currency precision)",
  })
  @IsOptional()
  @Transform(optionalDecimalTransform)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 3 })
  @Min(0)
  originPrice?: number;

  @ApiPropertyOptional({
    example: "2024-01-15",
    description: "Date the item was originally purchased (ISO 8601 date)",
  })
  @IsOptional()
  @IsDateString()
  purchasedOn?: string;

  @ApiPropertyOptional({ example: "Fisher-Price", description: "Brand name" })
  @IsOptional()
  @IsString()
  brand?: string;

  @ApiPropertyOptional({
    example: ["Wood", "Cotton"],
    description: "List of materials",
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  materials?: string[];

  @ApiPropertyOptional({
    example: ["Red", "Blue"],
    description: "Available colors",
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  colors?: string[];

  @ApiPropertyOptional({
    example: "60cm x 40cm x 35cm",
    description: "Item dimensions",
  })
  @IsOptional()
  @IsString()
  dimensions?: string;

  @ApiPropertyOptional({
    example: ["Cradle", "Mattress", "Mosquito Net"],
    description: "What is included in the box / package",
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  boxContains?: string[];
}

export class UpdateListingDto extends PartialType(CreateListingDto) {}

export class UpdateListingStatusDto {
  @ApiProperty({ enum: ["SOLD", "ACTIVE", "EXPIRED"] })
  @IsEnum(MarketplaceListingStatus)
  status: MarketplaceListingStatus;
}

// ─── Query ────────────────────────────────────────────────────────────────────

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

export class ListingQueryDto {
  @ApiPropertyOptional({ description: "Keyword search (title/description)" })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: MarketplaceCategory })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(MarketplaceCategory)
  category?: MarketplaceCategory;

  @ApiPropertyOptional({ enum: MarketplaceCondition })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(MarketplaceCondition)
  condition?: MarketplaceCondition;

  @ApiPropertyOptional({ description: "Saved user address ID to use for location/country filtering" })
  @IsOptional()
  @Transform(optionalNumberTransform)
  @IsInt()
  addressId?: number;

  @ApiPropertyOptional({ description: "Center zipcode / pincode for location/country filtering" })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  zipcode?: string;

  @ApiPropertyOptional({ description: "Alias for zipcode (Indian pincode support)" })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  pincode?: string;

  @ApiPropertyOptional({ description: "Optional country override (e.g. India, IN, US)" })
  @IsOptional()
  @Transform(emptyToUndefined)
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
      "When true, restrict P2P marketplace listings to the resolved country only. By default (false), P2P listings from all countries are shown sorted nearby-to-farther using straight-line distance.",
    default: false,
  })
  @IsOptional()
  @Transform(optionalBoolTransform)
  @IsBoolean()
  strictCountry?: boolean;

  @ApiPropertyOptional({
    description: "Alias for strictCountry",
    default: false,
  })
  @IsOptional()
  @Transform(optionalBoolTransform)
  @IsBoolean()
  countryStrict?: boolean;

  @ApiPropertyOptional({
    description:
      "Radius in km to filter P2P marketplace listings using straight-line distance (optional). Vendor products always filter by country.",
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

  @ApiPropertyOptional({ description: "Filter by featured listings" })
  @IsOptional()
  @Transform(optionalBoolTransform)
  @IsBoolean()
  isFeatured?: boolean;

  @ApiPropertyOptional({
    description:
      "Filter by vendor origin (true = vendor e-commerce products only, false = P2P marketplace listings only)",
  })
  @IsOptional()
  @Transform(optionalBoolTransform)
  @IsBoolean()
  isFromVendor?: boolean;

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

  @ApiPropertyOptional({
    enum: ["newest", "price_asc", "price_desc", "distance_asc"],
    description:
      "Sort order: P2P listings default to nearby-to-farther whenever user location/coordinates are present (unless price_asc/price_desc is selected); vendor listings default to newest.",
    default: "newest",
  })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  sortBy?: "newest" | "price_asc" | "price_desc" | "distance_asc";
}
