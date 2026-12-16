import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from "class-validator";

const boolTransform = ({ value }: { value: unknown }) =>
  value === "true" ? true : value === "false" ? false : value;

export class UpsertCountryDto {
  @ApiProperty({ example: "US", description: "ISO 3166-1 alpha-2 country code" })
  @IsString()
  @Length(2, 2)
  code: string;

  @ApiPropertyOptional({ example: "USA" })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  iso3?: string;

  @ApiProperty({ example: "United States" })
  @IsString()
  name: string;

  @ApiProperty({ example: "USD", description: "ISO 4217 currency code" })
  @IsString()
  @Length(3, 3)
  currencyCode: string;

  @ApiPropertyOptional({ example: "$" })
  @IsOptional()
  @IsString()
  currencySymbol?: string;

  @ApiPropertyOptional({ example: "+1" })
  @IsOptional()
  @IsString()
  phoneCode?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(boolTransform)
  @IsBoolean()
  requiresPostalCode?: boolean;

  @ApiPropertyOptional({ example: "^\\d{5}(-\\d{4})?$" })
  @IsOptional()
  @IsString()
  postalCodeRegex?: string;

  @ApiPropertyOptional({ example: "10001" })
  @IsOptional()
  @IsString()
  postalCodeExample?: string;

  @ApiPropertyOptional({ example: "State" })
  @IsOptional()
  @IsString()
  adminDivisionLabel?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  addressFormatJson?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(boolTransform)
  @IsBoolean()
  isActive?: boolean;
}

export class CreateAdminDivisionDto {
  @ApiProperty({ example: "US" })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiProperty({ example: "CA" })
  @IsString()
  code: string;

  @ApiProperty({ example: "California" })
  @IsString()
  name: string;

  @ApiPropertyOptional({ example: "STATE", default: "STATE" })
  @IsOptional()
  @IsString()
  divisionType?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(boolTransform)
  @IsBoolean()
  isActive?: boolean;
}

export class CreateCityDto {
  @ApiProperty({ example: "AE" })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  adminDivisionId?: number;

  @ApiProperty({ example: "Dubai" })
  @IsString()
  name: string;

  @ApiPropertyOptional({ example: "Jumeirah" })
  @IsOptional()
  @IsString()
  locality?: string;

  @ApiPropertyOptional({ example: 25.2048 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: 55.2708 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @Transform(boolTransform)
  @IsBoolean()
  isRemoteArea?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(boolTransform)
  @IsBoolean()
  isActive?: boolean;
}

export class CountryQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(boolTransform)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;
}

export class AdminDivisionQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(boolTransform)
  @IsBoolean()
  isActive?: boolean;
}

export class CitySearchQueryDto {
  @ApiPropertyOptional({ example: "US" })
  @IsOptional()
  @IsString()
  countryCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  adminDivisionId?: number;

  @ApiPropertyOptional({ example: "CA" })
  @IsOptional()
  @IsString()
  regionCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  q?: string;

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

export class PostalCodeSearchQueryDto {
  @ApiPropertyOptional({ example: "US" })
  @IsOptional()
  @IsString()
  countryCode?: string;

  @ApiPropertyOptional({ example: "United States" })
  @IsOptional()
  @IsString()
  country?: string;

  @ApiPropertyOptional({ example: "900" })
  @IsOptional()
  @IsString()
  q?: string;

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

export class ValidateAddressDto {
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
  city?: string;

  @ApiPropertyOptional({ example: "90001" })
  @IsOptional()
  @IsString()
  postalCode?: string;

  @ApiPropertyOptional({ example: "123 Sunset Blvd" })
  @IsOptional()
  @IsString()
  addressLine1?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  addressLine2?: string;
}
