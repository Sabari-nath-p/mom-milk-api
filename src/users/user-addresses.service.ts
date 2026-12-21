import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  GeolocationService,
  ResolvedZipLocation,
} from "../requests/services/geolocation.service";
import {
  currencyFromCountry,
  getCurrencyDecimals,
  normalizeCountryCode,
} from "../common/location.util";
import {
  CreateUserAddressDto,
  UpdateUserAddressDto,
} from "./dto/address.dto";

@Injectable()
export class UserAddressesService {
  constructor(
    private prisma: PrismaService,
    private geoService: GeolocationService,
  ) {}

  formatAddress(
    address: any,
    resolvedLocation?: Pick<
      ResolvedZipLocation,
      "country" | "countryCode" | "placeName"
    > | null,
  ) {
    const resolvedCountry =
      resolvedLocation?.country ?? address.country ?? null;
    const countryCode =
      resolvedLocation?.countryCode ?? normalizeCountryCode(resolvedCountry);

    const currency = currencyFromCountry(countryCode ?? resolvedCountry);

    return {
      ...address,
      country: resolvedCountry,
      pincode: address.zipcode,
      isSelected: Boolean(address.isDefault),
      countryCode,
      currency,
      currencyCode: currency.code,
      currencySymbol: currency.symbol,
      decimals: getCurrencyDecimals(currency.code),
    };
  }

  /**
   * Validate, resolve country from zipcode/pincode, and normalize `isDefault`
   * across a batch of addresses (used during profile completion or bulk creation).
   */
  async prepareAddressesForCreation(
    rawAddresses: CreateUserAddressDto[],
    defaults?: {
      recipientName?: string;
      phone?: string;
      fallbackZipcode?: string;
      defaultToFirst?: boolean;
    },
  ): Promise<{
    rows: Array<{
      label: string | null;
      recipientName: string | null;
      phone: string | null;
      addressLine1: string;
      addressLine2: string | null;
      city: string | null;
      state: string | null;
      zipcode: string;
      country: string | null;
      isDefault: boolean;
    }>;
    selectedZipcode: string | null;
    hasSelectedAddress: boolean;
  }> {
    if (!Array.isArray(rawAddresses) || rawAddresses.length === 0) {
      return { rows: [], selectedZipcode: null, hasSelectedAddress: false };
    }

    let explicitSelectedIdx = -1;
    rawAddresses.forEach((item, idx) => {
      if (item?.isSelected === true || item?.isDefault === true) {
        explicitSelectedIdx = idx;
      }
    });
    const defaultToFirst = defaults?.defaultToFirst ?? true;
    const activeIdx =
      explicitSelectedIdx >= 0
        ? explicitSelectedIdx
        : defaultToFirst
          ? 0
          : -1;

    const preparedRows: Array<{
      label: string | null;
      recipientName: string | null;
      phone: string | null;
      addressLine1: string;
      addressLine2: string | null;
      city: string | null;
      state: string | null;
      zipcode: string;
      country: string | null;
      isDefault: boolean;
    }> = [];

    for (let i = 0; i < rawAddresses.length; i++) {
      const item = rawAddresses[i];
      const addressLine1 = item?.addressLine1?.trim();
      if (!addressLine1) {
        throw new BadRequestException(
          `addresses[${i}].addressLine1 is required`,
        );
      }

      const zipcode = (
        item.zipcode ??
        item.pincode ??
        defaults?.fallbackZipcode ??
        ""
      ).trim();
      if (!zipcode) {
        throw new BadRequestException(
          `addresses[${i}].zipcode or pincode is required`,
        );
      }

      const zipInfo = await this.geoService.resolveZipLocation(zipcode, {
        fallbackCountry: item.country,
      });
      const resolvedCountry = zipInfo.country ?? item.country?.trim() ?? null;

      preparedRows.push({
        label: item.label?.trim() || null,
        recipientName:
          item.recipientName?.trim() || defaults?.recipientName?.trim() || null,
        phone: item.phone?.trim() || defaults?.phone?.trim() || null,
        addressLine1,
        addressLine2: item.addressLine2?.trim() || null,
        city: item.city?.trim() || null,
        state: item.state?.trim() || null,
        zipcode,
        country: resolvedCountry,
        isDefault: i === activeIdx,
      });
    }

    return {
      rows: preparedRows,
      selectedZipcode:
        activeIdx >= 0 ? (preparedRows[activeIdx]?.zipcode ?? null) : null,
      hasSelectedAddress: activeIdx >= 0,
    };
  }

  private async ensureOwnership(userId: number, addressId: number) {
    const address = await this.prisma.userAddress.findFirst({
      where: { id: addressId, userId },
    });
    if (!address) {
      throw new NotFoundException("Address not found");
    }
    return address;
  }

  async listMyAddresses(userId: number) {
    const addresses = await this.prisma.userAddress.findMany({
      where: { userId },
      orderBy: [
        { isDefault: "desc" },
        { updatedAt: "desc" },
        { createdAt: "desc" },
      ],
    });

    const uniqueZips = Array.from(
      new Set(addresses.map((a) => a.zipcode).filter(Boolean)),
    );
    const countryByZip = new Map<string, string>();
    if (uniqueZips.length > 0 && this.prisma.zipCode?.findMany) {
      const zipRows = await this.prisma.zipCode.findMany({
        where: { zipcode: { in: uniqueZips } },
        select: { zipcode: true, country: true },
      });
      for (const z of zipRows) {
        countryByZip.set(z.zipcode, z.country);
      }
    }

    const formatted = addresses.map((addr) => {
      const resolvedCountry = countryByZip.get(addr.zipcode) ?? addr.country;
      return this.formatAddress(addr, {
        country: resolvedCountry,
        countryCode: normalizeCountryCode(resolvedCountry),
        placeName: null,
      });
    });

    const selectedAddress =
      formatted.find((a) => a.isDefault) ?? formatted[0] ?? null;

    return {
      data: formatted,
      selectedAddress,
    };
  }

  async getSelectedAddress(userId: number) {
    const location = await this.geoService.resolveBrowseLocation({ userId });

    const address = await this.prisma.userAddress.findFirst({
      where: { userId },
      orderBy: [
        { isDefault: "desc" },
        { updatedAt: "desc" },
        { createdAt: "desc" },
      ],
    });

    const selectedAddress = address
      ? this.formatAddress(address, {
          country: location.country ?? address.country,
          countryCode: location.countryCode,
          placeName: location.placeName,
        })
      : null;

    return {
      selectedAddress,
      location,
    };
  }

  async getAddressById(userId: number, addressId: number) {
    const address = await this.ensureOwnership(userId, addressId);
    const zipInfo = await this.geoService.resolveZipLocation(address.zipcode, {
      fallbackCountry: address.country,
    });
    return this.formatAddress(address, zipInfo);
  }

  async createAddress(userId: number, dto: CreateUserAddressDto) {
    const addressLine1 = dto.addressLine1?.trim();
    if (!addressLine1) {
      throw new BadRequestException("addressLine1 is required");
    }

    const zipcode = (dto.zipcode ?? dto.pincode ?? "").trim();
    if (!zipcode) {
      throw new BadRequestException("zipcode or pincode is required");
    }

    const zipInfo = await this.geoService.resolveZipLocation(zipcode, {
      fallbackCountry: dto.country,
    });
    const resolvedCountry = zipInfo.country ?? dto.country?.trim() ?? null;

    const existingCount = await this.prisma.userAddress.count({
      where: { userId },
    });
    const makeDefault =
      existingCount === 0 || Boolean(dto.isSelected ?? dto.isDefault);

    const created = await this.prisma.$transaction(async (tx) => {
      if (makeDefault) {
        await tx.userAddress.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.userAddress.create({
        data: {
          userId,
          label: dto.label ?? null,
          recipientName: dto.recipientName ?? null,
          phone: dto.phone ?? null,
          addressLine1,
          addressLine2: dto.addressLine2 ?? null,
          city: dto.city ?? null,
          state: dto.state ?? null,
          zipcode,
          country: resolvedCountry,
          isDefault: makeDefault,
        },
      });
    });

    return this.formatAddress(created, zipInfo);
  }

  async updateAddress(
    userId: number,
    addressId: number,
    dto: UpdateUserAddressDto,
  ) {
    const existing = await this.ensureOwnership(userId, addressId);

    if (dto.addressLine1 !== undefined && !dto.addressLine1.trim()) {
      throw new BadRequestException("addressLine1 cannot be empty");
    }

    const nextZipcode = (dto.zipcode ?? dto.pincode)?.trim();
    if (
      (dto.zipcode !== undefined || dto.pincode !== undefined) &&
      !nextZipcode
    ) {
      throw new BadRequestException("zipcode or pincode cannot be empty");
    }

    const targetZipcode = nextZipcode ?? existing.zipcode;
    const fallbackCountry =
      dto.country !== undefined ? dto.country : existing.country;

    const zipInfo = await this.geoService.resolveZipLocation(targetZipcode, {
      fallbackCountry,
    });

    const resolvedCountry =
      nextZipcode !== undefined
        ? zipInfo.country ?? dto.country?.trim() ?? null
        : dto.country !== undefined
          ? dto.country.trim() || null
          : zipInfo.country ?? existing.country;

    const requestedDefault = dto.isSelected ?? dto.isDefault;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (requestedDefault === true) {
        await tx.userAddress.updateMany({
          where: { userId, isDefault: true, id: { not: addressId } },
          data: { isDefault: false },
        });
      }

      return tx.userAddress.update({
        where: { id: addressId },
        data: {
          ...(dto.label !== undefined && { label: dto.label || null }),
          ...(dto.recipientName !== undefined && {
            recipientName: dto.recipientName || null,
          }),
          ...(dto.phone !== undefined && { phone: dto.phone || null }),
          ...(dto.addressLine1 !== undefined && {
            addressLine1: dto.addressLine1.trim(),
          }),
          ...(dto.addressLine2 !== undefined && {
            addressLine2: dto.addressLine2 || null,
          }),
          ...(dto.city !== undefined && { city: dto.city || null }),
          ...(dto.state !== undefined && { state: dto.state || null }),
          ...(nextZipcode !== undefined && { zipcode: nextZipcode }),
          country: resolvedCountry,
          ...(requestedDefault !== undefined && { isDefault: requestedDefault }),
        },
      });
    });

    return this.formatAddress(updated, zipInfo);
  }

  async selectAddress(userId: number, addressId: number) {
    const existing = await this.ensureOwnership(userId, addressId);
    const zipInfo = await this.geoService.resolveZipLocation(existing.zipcode, {
      fallbackCountry: existing.country,
    });
    const resolvedCountry = zipInfo.country ?? existing.country ?? null;

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.userAddress.updateMany({
        where: { userId, isDefault: true, id: { not: addressId } },
        data: { isDefault: false },
      });

      return tx.userAddress.update({
        where: { id: addressId },
        data: {
          isDefault: true,
          ...(resolvedCountry && existing.country !== resolvedCountry
            ? { country: resolvedCountry }
            : {}),
        },
      });
    });

    const formatted = this.formatAddress(updated, zipInfo);
    return {
      ...formatted,
      location: {
        addressId: updated.id,
        zipcode: updated.zipcode,
        country: resolvedCountry,
        countryCode: formatted.countryCode,
        currency: formatted.currency,
      },
    };
  }

  async deleteAddress(userId: number, addressId: number) {
    const existing = await this.ensureOwnership(userId, addressId);

    const nextSelectedId = await this.prisma.$transaction(async (tx) => {
      await tx.userAddress.delete({ where: { id: addressId } });

      if (existing.isDefault) {
        const replacement = await tx.userAddress.findFirst({
          where: { userId },
          orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
        });
        if (replacement) {
          await tx.userAddress.update({
            where: { id: replacement.id },
            data: { isDefault: true },
          });
          return replacement.id;
        }
      }
      return null;
    });

    return {
      success: true,
      deletedAddressId: addressId,
      selectedAddressId: nextSelectedId,
    };
  }
}
