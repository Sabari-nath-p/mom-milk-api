import { Injectable, BadRequestException, NotFoundException, Optional } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateUserDto, UpdateUserDto, UserType } from "./dto/user.dto";
import { RequestStatus, MarketplaceListingStatus } from "@prisma/client";
import { GeolocationService } from "../requests/services/geolocation.service";
import { NotificationsService } from "../notifications/notifications.service";
import {
  DEFAULT_CURRENCY,
  currencyFromCountry,
  getCurrencyDecimals,
  normalizeCountryCode,
  resolveCurrencyByCode,
  toDecimalNumber,
} from "../common/location.util";

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    @Optional() private geoService?: GeolocationService,
    @Optional() private notificationsService?: NotificationsService,
  ) {}

  async create(createUserDto: CreateUserDto) {
    // Validate donor-specific fields if user type is DONOR
    if (createUserDto.userType === UserType.DONOR) {
      if (!createUserDto.description) {
        throw new BadRequestException(
          "Description is required for donor accounts",
        );
      }
      if (!createUserDto.babyDeliveryDate) {
        throw new BadRequestException(
          "Baby delivery date is required for donor accounts",
        );
      }
    }

    // Convert babyDeliveryDate string to Date if provided
    const userData: any = { ...createUserDto };
    if (userData.babyDeliveryDate) {
      userData.babyDeliveryDate = new Date(userData.babyDeliveryDate);
    }

    const createdUser = await this.prisma.user.create({
      data: userData,
    });

    if (createdUser.userType === UserType.DONOR) {
      this.notificationsService
        ?.notifyNearbyUsersOfNewDonor(
          createdUser.id,
          createdUser.name,
          createdUser.zipcode,
        )
        .catch((err) =>
          console.error("Error notifying nearby users of new donor:", err),
        );
    }

    return createdUser;
  }

  async findAll() {
    return this.prisma.user.findMany({
      include: {
        babies: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async findOne(id: number) {
    return this.prisma.user.findUnique({
      where: { id },
      include: {
        babies: true,
      },
    });
  }

  async findByEmail(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
    });
  }

  async getProfileWithListings(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        zipcode: true,
        description: true,
        profilePhoto: true,
        availableForDonation: true,
        isAvailable: true,
        userType: true,
        bloodGroup: true,
        babyDeliveryDate: true,
        healthStyle: true,
        tags: true,
        ableToShareMedicalRecord: true,
        language: true,
        facebookLink: true,
        instagramLink: true,
        marketplaceListings: {
          where: { status: "ACTIVE" },
          include: {
            images: { orderBy: { sortOrder: "asc" } },
            _count: { select: { savedBy: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!user) {
      throw new NotFoundException("User not found");
    }

    const zipInfo =
      user.zipcode && this.geoService?.resolveZipLocation
        ? await this.geoService.resolveZipLocation(user.zipcode, {
            allowExternalLookup: false,
          })
        : null;
    const country = zipInfo?.country ?? null;
    const countryCode = zipInfo?.countryCode ?? normalizeCountryCode(country);
    const userCurrency = currencyFromCountry(countryCode ?? country);

    return {
      ...user,
      country,
      countryCode,
      currency: userCurrency,
      currencyCode: userCurrency.code,
      currencySymbol: userCurrency.symbol,
      currencyDecimals: getCurrencyDecimals(userCurrency.code),
      marketplaceListings: (user.marketplaceListings ?? []).map(
        (listing: any) => {
          const listingCurrency = listing.currencyCode
            ? {
                code: listing.currencyCode,
                symbol:
                  listing.currencySymbol ??
                  resolveCurrencyByCode(listing.currencyCode)?.symbol ??
                  DEFAULT_CURRENCY.symbol,
              }
            : userCurrency;
          return {
            ...listing,
            price: toDecimalNumber(listing.price) ?? 0,
            originPrice: toDecimalNumber(listing.originPrice),
            currencyCode: listingCurrency.code,
            currencySymbol: listingCurrency.symbol,
            currency: listingCurrency,
          };
        },
      ),
    };
  }

  async findByUserType(userType: UserType) {
    return this.prisma.user.findMany({
      where: { userType },
      orderBy: { createdAt: "desc" },
    });
  }

  async findDonors(tagsStr?: string) {
    const where: any = { userType: UserType.DONOR };
    
    if (tagsStr) {
      const tagsArray = tagsStr.split(',').map(t => t.trim());
      // Match users who have ANY of the provided tags (using OR)
      where.OR = tagsArray.map(tag => ({
        tags: { contains: `"${tag}"` }
      }));
    }

    const donors = await this.prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });

    // Parse the JSON string array back to actual arrays for the response
    return donors.map(donor => {
      const mapped = { ...donor };
      if (mapped.tags) {
        try {
          mapped.tags = JSON.parse(mapped.tags as unknown as string);
        } catch (e) {}
      }
      if (mapped.healthStyle) {
        try {
          mapped.healthStyle = JSON.parse(mapped.healthStyle as unknown as string);
        } catch (e) {}
      }
      return mapped;
    });
  }

  async findBuyers() {
    return this.prisma.user.findMany({
      where: { userType: UserType.BUYER },
      orderBy: { createdAt: "desc" },
    });
  }

  async findAdmins() {
    return this.prisma.user.findMany({
      where: { userType: UserType.ADMIN },
      orderBy: { createdAt: "desc" },
    });
  }

  async findDonorsByZipcode(zipcode: string) {
    return this.prisma.user.findMany({
      where: {
        userType: UserType.DONOR,
        zipcode: zipcode,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async findDonorsWillingToShareMedicalRecord() {
    return this.prisma.user.findMany({
      where: {
        userType: UserType.DONOR,
        ableToShareMedicalRecord: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  // ─── Dashboard & Activity Summaries ───────────────────────────────────────

  async getDonorSummary(donorId: number) {
    const [activeListings, pendingRequests, acceptedRequests, totalDonations] = await Promise.all([
      this.prisma.marketplaceListing.count({
        where: { userId: donorId, status: MarketplaceListingStatus.ACTIVE },
      }),
      this.prisma.milkRequest.count({
        where: { donorId: donorId, status: RequestStatus.PENDING },
      }),
      this.prisma.milkRequest.count({
        where: { donorId: donorId, status: RequestStatus.ACCEPTED },
      }),
      this.prisma.milkRequest.count({
        where: { donorId: donorId, status: RequestStatus.COMPLETED },
      }),
    ]);

    return {
      activeListings,
      pendingRequests,
      acceptedRequests,
      totalDonations,
    };
  }

  async getDonorRecentActivity(donorId: number, limit: number = 5) {
    const [recentRequestsCame, recentAcceptancesDone] = await Promise.all([
      this.prisma.milkRequest.findMany({
        where: { donorId: donorId, status: RequestStatus.PENDING },
        orderBy: { createdAt: "desc" },
        take: limit,
        include: { requester: { select: { id: true, name: true, profilePhoto: true } } },
      }),
      this.prisma.milkRequest.findMany({
        where: { donorId: donorId, status: RequestStatus.ACCEPTED },
        orderBy: { acceptedAt: "desc" },
        take: limit,
        include: { requester: { select: { id: true, name: true, profilePhoto: true } } },
      }),
    ]);

    return {
      recentRequestsCame,
      recentAcceptancesDone,
    };
  }

  async getBuyerSummary(buyerId: number) {
    const [activeRequests, pendingAcceptance, acceptedDonors, completedDeliveries] = await Promise.all([
      this.prisma.milkRequest.count({
        where: {
          requesterId: buyerId,
          status: { in: [RequestStatus.PENDING, RequestStatus.ACCEPTED] },
        },
      }),
      this.prisma.milkRequest.count({
        where: { requesterId: buyerId, status: RequestStatus.PENDING },
      }),
      this.prisma.milkRequest.count({
        where: { requesterId: buyerId, status: RequestStatus.ACCEPTED },
      }),
      this.prisma.milkRequest.count({
        where: { requesterId: buyerId, status: RequestStatus.COMPLETED },
      }),
    ]);

    return {
      activeRequests,
      pendingAcceptance,
      acceptedDonors,
      completedDeliveries,
    };
  }

  async getBuyerRecentActivity(buyerId: number, limit: number = 5) {
    const recentRequests = await this.prisma.milkRequest.findMany({
      where: { requesterId: buyerId },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: { donor: { select: { id: true, name: true, profilePhoto: true } } },
    });

    return {
      recentRequests,
    };
  }

  async update(id: number, updateUserDto: UpdateUserDto) {
    // Convert babyDeliveryDate string to Date if provided
    const userData: any = { ...updateUserDto };
    if (userData.babyDeliveryDate) {
      userData.babyDeliveryDate = new Date(userData.babyDeliveryDate);
    }

    return this.prisma.user.update({
      where: { id },
      data: userData,
    });
  }

  async remove(id: number) {
    return this.prisma.user.delete({
      where: { id },
    });
  }
}
