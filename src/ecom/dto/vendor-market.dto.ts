import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { DeliveryCoverageLevel, VendorApprovalStatus } from "@prisma/client";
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

export class UpsertVendorMarketDto {
  @ApiProperty({ example: "US", description: "ISO 3166-1 alpha-2 country code" })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @ApiPropertyOptional({ example: "USD", description: "ISO 4217 currency code" })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  defaultCurrency?: string;
}

export class ConfigureVendorMarketsDto {
  @ApiPropertyOptional({ example: "US", description: "Primary business country (ISO 3166-1 alpha-2)" })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  primaryCountryCode?: string;

  @ApiProperty({ type: [UpsertVendorMarketDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpsertVendorMarketDto)
  markets: UpsertVendorMarketDto[];
}

export class UpdateVendorMarketDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @ApiPropertyOptional({ example: "AED" })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  defaultCurrency?: string;
}

export class CreateVendorWarehouseDto {
  @ApiProperty({ example: "California Fulfillment Hub" })
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name: string;

  @ApiProperty({ example: "US-CA-01" })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  code: string;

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

  @ApiProperty({ example: "1230 Harbor Gateway Blvd" })
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  addressLine1: string;

  @ApiPropertyOptional({ example: "Suite 400" })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  addressLine2?: string;

  @ApiPropertyOptional({ example: 33.9731 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  latitude?: number;

  @ApiPropertyOptional({ example: -118.2479 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  longitude?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateVendorWarehouseDto extends PartialType(CreateVendorWarehouseDto) {}

export class CreateDeliveryZoneDto {
  @ApiProperty({ example: "US" })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiProperty({ enum: DeliveryCoverageLevel, example: DeliveryCoverageLevel.REGION })
  @IsEnum(DeliveryCoverageLevel)
  coverageLevel: DeliveryCoverageLevel;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  adminDivisionId?: number;

  @ApiPropertyOptional({ example: "CA" })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  regionCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  cityId?: number;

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

  @ApiPropertyOptional({ example: "90001" })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  postalCodeStart?: string;

  @ApiPropertyOptional({ example: "90299" })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  postalCodeEnd?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  priority?: number;
}

export class UpdateDeliveryZoneDto extends PartialType(CreateDeliveryZoneDto) {}

export class CreateDeliveryExclusionDto {
  @ApiProperty({ example: "US" })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiProperty({ enum: DeliveryCoverageLevel, example: DeliveryCoverageLevel.POSTAL_CODE })
  @IsEnum(DeliveryCoverageLevel)
  coverageLevel: DeliveryCoverageLevel;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  adminDivisionId?: number;

  @ApiPropertyOptional({ example: "AK" })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  regionCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  cityId?: number;

  @ApiPropertyOptional({ example: "Remote Island" })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  cityName?: string;

  @ApiPropertyOptional({ example: "90009" })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  postalCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  postalCodeStart?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  postalCodeEnd?: string;

  @ApiPropertyOptional({ example: "Restricted hazardous zone" })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateDeliveryExclusionDto extends PartialType(CreateDeliveryExclusionDto) {}

export class AdminUpdateVendorApprovalDto {
  @ApiProperty({ enum: VendorApprovalStatus, example: VendorApprovalStatus.APPROVED })
  @IsEnum(VendorApprovalStatus)
  approvalStatus: VendorApprovalStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isVerified?: boolean;
}
