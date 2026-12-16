import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsInt, IsOptional, IsPositive, IsString, Length, MaxLength, Min } from "class-validator";
import { Type } from "class-transformer";

export class AddToCartDto {
  @ApiProperty({ description: "Product ID" })
  @IsInt()
  @IsPositive()
  productId: number;

  @ApiPropertyOptional({
    description: "Variant ID (required for variant products)",
  })
  @IsOptional()
  @IsInt()
  @IsPositive()
  variantId?: number;

  @ApiProperty({ default: 1 })
  @IsInt()
  @IsPositive()
  @Type(() => Number)
  quantity: number;
}

export class UpdateCartItemDto {
  @ApiProperty({ description: "New quantity (0 to remove)" })
  @IsInt()
  @Min(0)
  @Type(() => Number)
  quantity: number;
}

export class SetCartCountryDto {
  @ApiProperty({ example: "US", description: "Selected ISO 3166-1 alpha-2 country code" })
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
