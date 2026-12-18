import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsBoolean, IsOptional, IsString, MaxLength } from "class-validator";

const trimString = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

const trimOptionalString = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() || undefined : value;

const booleanTransform = ({ value }: { value: unknown }) => {
  if (value === true || value === "true" || value === "1") return true;
  if (value === false || value === "false" || value === "0") return false;
  return value;
};

export class CreateUserAddressDto {
  @ApiPropertyOptional({
    example: "Home",
    description: "Address label such as Home, Work, or Parents",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(80)
  label?: string;

  @ApiPropertyOptional({ example: "Ananya Sharma" })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(120)
  recipientName?: string;

  @ApiPropertyOptional({ example: "+919876543210" })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiProperty({ example: "12 MG Road, Indiranagar" })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(191)
  addressLine1: string;

  @ApiPropertyOptional({ example: "Near Metro Station" })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(191)
  addressLine2?: string;

  @ApiPropertyOptional({ example: "Bengaluru" })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(100)
  city?: string;

  @ApiPropertyOptional({ example: "Karnataka" })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(100)
  state?: string;

  @ApiPropertyOptional({
    example: "560001",
    description: "Postal code / zipcode (required unless pincode is provided)",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(20)
  zipcode?: string;

  @ApiPropertyOptional({
    example: "560001",
    description: "Alias for zipcode (Indian pincode support)",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(20)
  pincode?: string;

  @ApiPropertyOptional({
    example: "India",
    description: "Optional country (auto-resolved from zipcode/pincode if omitted)",
  })
  @IsOptional()
  @Transform(trimOptionalString)
  @IsString()
  @MaxLength(100)
  country?: string;

  @ApiPropertyOptional({
    default: false,
    description: "Mark this address as the active/default selected address",
  })
  @IsOptional()
  @Transform(booleanTransform)
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({
    default: false,
    description: "Alias for isDefault (marks this address as selected)",
  })
  @IsOptional()
  @Transform(booleanTransform)
  @IsBoolean()
  isSelected?: boolean;
}

export class UpdateUserAddressDto extends PartialType(CreateUserAddressDto) {}
