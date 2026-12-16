import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { ShippingRateType } from "@prisma/client";
import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";

export class CreateShippingRateRuleDto {
  @ApiPropertyOptional({ example: "US", description: "Target ISO country code (null for all countries)" })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  countryCode?: string;

  @ApiPropertyOptional({ example: "CA", description: "Optional state / province / region code" })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  regionCode?: string;

  @ApiProperty({ example: "USD", default: "USD" })
  @IsString()
  @Length(3, 3)
  currency: string;

  @ApiProperty({ example: 9.99, default: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  baseRate: number;

  @ApiPropertyOptional({ example: 2.5, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  perKgRate?: number;

  @ApiPropertyOptional({ example: 1.5, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  perItemRate?: number;

  @ApiPropertyOptional({ example: 0.05, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  perKmRate?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minOrderValue?: number;

  @ApiPropertyOptional({ example: 10000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxOrderValue?: number;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  freeShippingThreshold?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minWeightKg?: number;

  @ApiPropertyOptional({ example: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxWeightKg?: number;

  @ApiPropertyOptional({ example: 12.0, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  remoteAreaSurcharge?: number;

  @ApiPropertyOptional({ example: 5.0, default: 0, description: "Customs duty percentage of item subtotal" })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  customsDutyPercent?: number;

  @ApiPropertyOptional({ example: 3.5, default: 0, description: "Flat customs clearance fee" })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  customsFlatFee?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  priority?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateShippingRateRuleDto extends PartialType(CreateShippingRateRuleDto) {}

export class CreateShippingMethodDto {
  @ApiPropertyOptional({ description: "Optional warehouse scope" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  warehouseId?: number;

  @ApiPropertyOptional({ description: "Optional shipping profile scope" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  shippingProfileId?: number;

  @ApiProperty({ example: "DHL International Express" })
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name: string;

  @ApiProperty({ example: "DHL_INTL" })
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  code: string;

  @ApiPropertyOptional({ example: "DHL", default: "MANUAL" })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  carrierCode?: string;

  @ApiProperty({ enum: ShippingRateType, default: ShippingRateType.FLAT })
  @IsEnum(ShippingRateType)
  rateType: ShippingRateType;

  @ApiPropertyOptional({ example: "IN" })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  originCountryCode?: string;

  @ApiPropertyOptional({ example: "US" })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  destinationCountryCode?: string;

  @ApiPropertyOptional({ default: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  estimatedMinDays?: number;

  @ApiPropertyOptional({ default: 7 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  estimatedMaxDays?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @ApiPropertyOptional({ type: [CreateShippingRateRuleDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateShippingRateRuleDto)
  rateRules?: CreateShippingRateRuleDto[];
}

export class UpdateShippingMethodDto extends PartialType(CreateShippingMethodDto) {}

export class SetCartDestinationDto {
  @ApiProperty({ example: "US" })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiPropertyOptional({ example: "CA" })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  regionCode?: string;

  @ApiPropertyOptional({ example: "Los Angeles" })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  cityName?: string;

  @ApiPropertyOptional({ example: "90001" })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  postalCode?: string;
}

export class ShippingQuoteRequestItemDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  productId: number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  variantId?: number;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity: number;
}

export class CalculateShippingQuoteDto {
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

  @ApiPropertyOptional({ type: [ShippingQuoteRequestItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ShippingQuoteRequestItemDto)
  items?: ShippingQuoteRequestItemDto[];
}
