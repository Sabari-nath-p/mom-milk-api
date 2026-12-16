import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { VendorApprovalStatus } from "@prisma/client";
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateVendorDto {
  @ApiProperty({ example: "Baby World Store" })
  @IsString()
  @MaxLength(100)
  storeName: string;

  @ApiPropertyOptional({ example: "Premium baby products for your little one" })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: "https://cdn.example.com/logo.png" })
  @IsOptional()
  @IsString()
  logoUrl?: string;

  @ApiPropertyOptional({ example: "600001" })
  @IsOptional()
  @IsString()
  zipcode?: string;

  @ApiPropertyOptional({ example: "123 Main St, Chennai" })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ example: "Suite 12" })
  @IsOptional()
  @IsString()
  addressLine2?: string;

  @ApiPropertyOptional({ example: "Chennai" })
  @IsOptional()
  @IsString()
  cityName?: string;

  @ApiPropertyOptional({ example: "TN" })
  @IsOptional()
  @IsString()
  regionCode?: string;

  @ApiPropertyOptional({ example: "IN", description: "Primary business country (ISO 3166-1 alpha-2)" })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  primaryCountryCode?: string;

  @ApiPropertyOptional({ example: ["IN", "AE"], description: "Initial operating markets" })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  operatingCountries?: string[];

  @ApiPropertyOptional({
    example: "SecurePass123!",
    description: "Password for vendor account (allows logging in with email and password)",
  })
  @IsOptional()
  @IsString()
  @MinLength(6, { message: "Password must be at least 6 characters long" })
  password?: string;
}

export class UpdateVendorDto extends PartialType(CreateVendorDto) {}

export class AdminUpdateVendorDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isVerified?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ enum: VendorApprovalStatus })
  @IsOptional()
  @IsEnum(VendorApprovalStatus)
  approvalStatus?: VendorApprovalStatus;
}

export * from "./vendor-market.dto";

export {
  VendorSendOtpDto,
  VendorLoginDto,
  VendorPasswordLoginDto,
  RegisterVendorDto,
  UpdateVendorPasswordDto,
  VendorAuthResponseDto,
  VendorProfileResponseDto,
  VendorRegisterResponseDto,
} from "../../auth/dto/auth.dto";
