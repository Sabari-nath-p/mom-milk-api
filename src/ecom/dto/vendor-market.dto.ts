import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { VendorApprovalStatus } from "@prisma/client";
import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Length,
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
  @ApiPropertyOptional({
    example: "IN",
    description: "Optional registered primary business country (kept independent from operating selling markets)",
  })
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
