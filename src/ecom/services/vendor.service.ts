import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
  UnauthorizedException,
  Logger,
} from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { MailService } from "../../mail/mail.service";
import { UserType, VendorApprovalStatus } from "@prisma/client";
import {
  CreateVendorDto,
  UpdateVendorDto,
  AdminUpdateVendorDto,
  AdminUpdateVendorApprovalDto,
  RegisterVendorDto,
  UpdateVendorPasswordDto,
} from "../dto/vendor.dto";
import { PasswordUtil } from "../../auth/utils/password.util";

@Injectable()
export class VendorService {
  private readonly logger = new Logger(VendorService.name);
  private readonly OTP_EXPIRY_MINUTES = 5;

  constructor(
    private prisma: PrismaService,
    private mailService: MailService,
  ) {}

  private async resolveBusinessCountryAndPostal(
    primaryCountryCode?: string,
    zipcode?: string,
  ): Promise<{ primaryCountryCode: string | null; zipcode: string }> {
    const cleanPostal = zipcode?.trim() ?? "";
    if (!primaryCountryCode) {
      if (!cleanPostal) {
        throw new BadRequestException("zipcode is required when primaryCountryCode is not specified");
      }
      return { primaryCountryCode: null, zipcode: cleanPostal };
    }

    const code = primaryCountryCode.trim().toUpperCase();
    const country = await this.prisma.country.findUnique({ where: { code } });
    if (!country || !country.isActive) {
      throw new BadRequestException(`Unsupported or inactive country '${code}'`);
    }

    if (country.requiresPostalCode && !cleanPostal) {
      throw new BadRequestException(`Postal code is required for ${country.name}`);
    }

    if (cleanPostal && country.postalCodeRegex) {
      const regex = new RegExp(country.postalCodeRegex, "i");
      if (!regex.test(cleanPostal)) {
        throw new BadRequestException(
          `Invalid postal code '${cleanPostal}' for ${country.name}` +
            (country.postalCodeExample ? ` (e.g. ${country.postalCodeExample})` : ""),
        );
      }
    }

    return { primaryCountryCode: country.code, zipcode: cleanPostal };
  }

  private async syncInitialMarkets(
    vendorId: number,
    primaryCountryCode: string | null,
    operatingCountries?: string[],
  ) {
    const codes = new Set<string>();
    if (primaryCountryCode) codes.add(primaryCountryCode);
    for (const c of operatingCountries ?? []) {
      if (c?.trim()) codes.add(c.trim().toUpperCase());
    }

    for (const code of codes) {
      const country = await this.prisma.country.findUnique({ where: { code } });
      if (!country || !country.isActive) continue;
      await this.prisma.vendorMarket.upsert({
        where: { vendorId_countryCode: { vendorId, countryCode: code } },
        update: {
          isActive: true,
          isPrimary: primaryCountryCode ? code === primaryCountryCode : false,
        },
        create: {
          vendorId,
          countryCode: code,
          isActive: true,
          isPrimary: primaryCountryCode ? code === primaryCountryCode : false,
          defaultCurrency: country.currencyCode,
        },
      });
    }
  }

  /**
   * Direct public vendor registration with owner details, password, and store info.
   * Creates or links User, hashes password, creates Vendor profile, and generates OTP for verification.
   */
  async directRegister(dto: RegisterVendorDto) {
    const {
      name,
      email,
      phone,
      password,
      storeName,
      description,
      logoUrl,
      zipcode,
      address,
      addressLine2,
      cityName,
      regionCode,
      primaryCountryCode,
      operatingCountries,
    } = dto;

    const geoResolved = await this.resolveBusinessCountryAndPostal(
      primaryCountryCode,
      zipcode,
    );

    // Check if user already exists
    let user = await this.prisma.user.findUnique({
      where: { email },
      include: { vendorProfile: true },
    });

    if (user?.vendorProfile) {
      throw new ConflictException(
        "A vendor account already exists with this email address. Please log in.",
      );
    }

    // If user does not exist, create the user
    if (!user) {
      user = (await this.prisma.user.create({
        data: {
          name,
          email,
          phone,
          zipcode: geoResolved.zipcode,
          userType: UserType.BUYER,
          isNew: false,
          isActive: true,
          lastLoginAt: new Date(),
        },
        include: { vendorProfile: true },
      })) as any;
    }

    // Hash the password
    const passwordHash = PasswordUtil.hashPassword(password);
    const serializedDesc = PasswordUtil.serializeVendorDescription(
      description,
      passwordHash,
    );

    // Create the vendor profile (do NOT auto-assign delivery coverage from registered country)
    const vendor = await this.prisma.vendor.create({
      data: {
        userId: user.id,
        storeName,
        description: serializedDesc,
        logoUrl,
        zipcode: geoResolved.zipcode,
        address,
        addressLine2,
        cityName,
        regionCode,
        primaryCountryCode: geoResolved.primaryCountryCode,
        isActive: true,
        isVerified: false,
        approvalStatus: VendorApprovalStatus.APPROVED,
      },
    });

    await this.syncInitialMarkets(
      vendor.id,
      geoResolved.primaryCountryCode,
      operatingCountries,
    );

    // Generate 6-digit OTP for verification
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + this.OTP_EXPIRY_MINUTES);

    // Save OTP to database
    await this.prisma.otpVerification.create({
      data: {
        email,
        otp,
        expiresAt,
      },
    });

    // Send OTP email (do not fail registration if SMTP fails)
    try {
      await this.mailService.sendOtpEmail(email, otp);
    } catch (mailError) {
      this.logger.error(
        `Failed to send vendor registration OTP email to ${email}:`,
        mailError,
      );
    }

    return {
      success: true,
      message:
        "Vendor registered successfully. OTP sent to your email for verification. Please verify OTP using the vendor login endpoint to generate your access token.",
      email,
      expiresAt,
    };
  }

  /**
   * Authenticated user upgrading to vendor.
   */
  async register(userId: number, dto: CreateVendorDto) {
    const existing = await this.prisma.vendor.findUnique({ where: { userId } });
    if (existing) {
      throw new ConflictException("You already have a vendor profile");
    }

    const geoResolved = await this.resolveBusinessCountryAndPostal(
      dto.primaryCountryCode,
      dto.zipcode,
    );

    let serializedDesc = dto.description ?? null;
    if (dto.password) {
      const passwordHash = PasswordUtil.hashPassword(dto.password);
      serializedDesc = PasswordUtil.serializeVendorDescription(
        dto.description,
        passwordHash,
      );
    }

    const vendor = await this.prisma.vendor.create({
      data: {
        userId,
        storeName: dto.storeName,
        description: serializedDesc,
        logoUrl: dto.logoUrl,
        zipcode: geoResolved.zipcode,
        address: dto.address,
        addressLine2: dto.addressLine2,
        cityName: dto.cityName,
        regionCode: dto.regionCode,
        primaryCountryCode: geoResolved.primaryCountryCode,
        isActive: true,
        isVerified: false,
        approvalStatus: VendorApprovalStatus.APPROVED,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            userType: true,
          },
        },
        markets: { include: { country: true } },
      },
    });

    await this.syncInitialMarkets(
      vendor.id,
      geoResolved.primaryCountryCode,
      dto.operatingCountries,
    );

    return PasswordUtil.sanitizeVendor(vendor);
  }

  async getMyProfile(userId: number) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        markets: { where: { isActive: true }, include: { country: true } },
        warehouses: { where: { isActive: true } },
        _count: { select: { products: true } },
      },
    });
    if (!vendor) throw new NotFoundException("Vendor profile not found");
    return PasswordUtil.sanitizeVendor(vendor);
  }

  async getPublicProfile(vendorId: number) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
      include: {
        user: { select: { id: true, name: true } },
        markets: { where: { isActive: true }, include: { country: true } },
        _count: { select: { products: true } },
      },
    });
    if (!vendor) throw new NotFoundException("Vendor not found");
    return PasswordUtil.sanitizeVendor(vendor);
  }

  async update(userId: number, dto: UpdateVendorDto) {
    const vendor = await this.prisma.vendor.findUnique({ where: { userId } });
    if (!vendor) throw new NotFoundException("Vendor profile not found");

    const updateData: any = {};
    if (dto.storeName !== undefined) updateData.storeName = dto.storeName;
    if (dto.logoUrl !== undefined) updateData.logoUrl = dto.logoUrl;
    if (dto.zipcode !== undefined) updateData.zipcode = dto.zipcode.trim();
    if (dto.address !== undefined) updateData.address = dto.address;
    if (dto.addressLine2 !== undefined) updateData.addressLine2 = dto.addressLine2;
    if (dto.cityName !== undefined) updateData.cityName = dto.cityName;
    if (dto.regionCode !== undefined) updateData.regionCode = dto.regionCode;
    if (dto.primaryCountryCode !== undefined) {
      const code = dto.primaryCountryCode.trim().toUpperCase();
      const country = await this.prisma.country.findUnique({ where: { code } });
      if (!country || !country.isActive) {
        throw new BadRequestException(`Unsupported or inactive country '${code}'`);
      }
      updateData.primaryCountryCode = country.code;
    }

    // Handle password and description updates
    if (dto.description !== undefined || dto.password !== undefined) {
      const { description: currentBio, passwordHash: currentHash } =
        PasswordUtil.parseVendorDescription(vendor.description);

      const newBio = dto.description !== undefined ? dto.description : currentBio;
      const newHash = dto.password
        ? PasswordUtil.hashPassword(dto.password)
        : currentHash;

      updateData.description = PasswordUtil.serializeVendorDescription(
        newBio,
        newHash,
      );
    }

    const updated = await this.prisma.vendor.update({
      where: { userId },
      data: updateData,
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
    });

    return PasswordUtil.sanitizeVendor(updated);
  }

  /**
   * Update or set a vendor password for password login.
   */
  async updatePassword(userId: number, dto: UpdateVendorPasswordDto) {
    const vendor = await this.prisma.vendor.findUnique({ where: { userId } });
    if (!vendor) throw new NotFoundException("Vendor profile not found");

    const { description, passwordHash } = PasswordUtil.parseVendorDescription(
      vendor.description,
    );

    // If an existing password was set, verify the current password
    const storedHash = (vendor as any).password || passwordHash;
    if (storedHash) {
      if (!dto.currentPassword) {
        throw new BadRequestException(
          "Current password is required to change password",
        );
      }
      const isCurrentValid = PasswordUtil.verifyPassword(
        dto.currentPassword,
        storedHash,
      );
      if (!isCurrentValid) {
        throw new UnauthorizedException("Current password is incorrect");
      }
    }

    const newHash = PasswordUtil.hashPassword(dto.newPassword);
    const serializedDesc = PasswordUtil.serializeVendorDescription(
      description,
      newHash,
    );

    await this.prisma.vendor.update({
      where: { userId },
      data: { description: serializedDesc },
    });

    return {
      success: true,
      message: "Vendor password updated successfully",
    };
  }

  async adminUpdate(vendorId: number, dto: AdminUpdateVendorDto) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
    });
    if (!vendor) throw new NotFoundException("Vendor not found");

    const updated = await this.prisma.vendor.update({
      where: { id: vendorId },
      data: dto,
    });

    return PasswordUtil.sanitizeVendor(updated);
  }

  async updateApproval(vendorId: number, dto: AdminUpdateVendorApprovalDto) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
    });
    if (!vendor) throw new NotFoundException("Vendor not found");

    const updated = await this.prisma.vendor.update({
      where: { id: vendorId },
      data: {
        approvalStatus: dto.approvalStatus,
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        ...(dto.isVerified !== undefined && { isVerified: dto.isVerified }),
      },
    });

    return PasswordUtil.sanitizeVendor(updated);
  }

  async listAll(page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [vendors, total] = await Promise.all([
      this.prisma.vendor.findMany({
        skip,
        take: limit,
        include: {
          user: { select: { id: true, name: true, email: true } },
          _count: { select: { products: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.vendor.count(),
    ]);
    return {
      data: vendors.map((v) => PasswordUtil.sanitizeVendor(v)),
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: limit,
      },
    };
  }

  async ensureVendorOwnsProduct(userId: number, productId: number) {
    const vendor = await this.prisma.vendor.findUnique({ where: { userId } });
    if (!vendor)
      throw new ForbiddenException("You are not a registered vendor");

    const product = await this.prisma.ecomProduct.findFirst({
      where: { id: productId, vendorId: vendor.id },
    });
    if (!product)
      throw new ForbiddenException("Product not found or access denied");

    return { vendor, product };
  }

  async getVendorByUserId(userId: number) {
    return this.prisma.vendor.findUnique({ where: { userId } });
  }
}
