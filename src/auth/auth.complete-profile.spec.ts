import {
  BadRequestException,
  ConflictException,
  ValidationPipe,
} from "@nestjs/common";
import { UserType } from "@prisma/client";
import { GeolocationService } from "../requests/services/geolocation.service";
import { UserAddressesService } from "../users/user-addresses.service";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { CompleteProfileRequestDto } from "./dto/auth.dto";

describe("AuthController & AuthService - Complete Profile with Addresses", () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
    skipMissingProperties: true,
  });

  const zipDirectory: Record<
    string,
    {
      zipcode: string;
      country: string;
      placeName: string;
      latitude: number;
      longitude: number;
    }
  > = {
    "560001": {
      zipcode: "560001",
      country: "India",
      placeName: "Bengaluru, KA",
      latitude: 12.9716,
      longitude: 77.5946,
    },
    "600001": {
      zipcode: "600001",
      country: "India",
      placeName: "Chennai, TN",
      latitude: 13.0827,
      longitude: 80.2707,
    },
    "10001": {
      zipcode: "10001",
      country: "United States",
      placeName: "New York, NY",
      latitude: 40.7505,
      longitude: -73.9934,
    },
  };

  let prisma: any;
  let geoService: GeolocationService;
  let userAddressesService: UserAddressesService;
  let authService: AuthService;
  let authController: AuthController;
  let mailService: any;
  let notificationsService: any;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const createdAddresses = (data.addresses?.create ?? []).map(
            (addr: any, index: number) => ({
              id: index + 1,
              userId: 42,
              ...addr,
              createdAt: new Date("2026-12-18T12:00:00Z"),
              updatedAt: new Date("2026-12-18T12:00:00Z"),
            }),
          );
          const { addresses: _nested, ...userFields } = data;
          return {
            id: 42,
            ...userFields,
            addresses: createdAddresses,
            createdAt: new Date("2026-12-18T12:00:00Z"),
            updatedAt: new Date("2026-12-18T12:00:00Z"),
          };
        }),
        update: jest.fn(),
      },
      userAddress: {
        count: jest.fn().mockResolvedValue(1),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      zipCode: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          return zipDirectory[where.zipcode] ?? null;
        }),
      },
      $transaction: jest.fn().mockImplementation(async (fn: any) => fn(prisma)),
    };

    const configService: any = { get: jest.fn().mockReturnValue(undefined) };
    geoService = new GeolocationService(prisma, configService);
    userAddressesService = new UserAddressesService(prisma, geoService);
    const jwtService: any = {
      sign: jest.fn().mockReturnValue("mock-jwt-token"),
    };
    mailService = {
      sendZipcodeNotFoundEmail: jest.fn().mockResolvedValue(undefined),
    };
    notificationsService = {
      notifyNearbyUsers: jest.fn().mockResolvedValue(undefined),
    };

    authService = new AuthService(
      prisma,
      jwtService,
      mailService,
      {} as any,
      geoService,
      notificationsService,
      userAddressesService,
    );
    authController = new AuthController(authService, {} as any);
  });

  it("validates and saves multiple addresses in POST /auth/complete-profile and infers primary zipcode", async () => {
    const validatedDto = await pipe.transform(
      {
        email: "ananya@example.com",
        name: "Ananya Sharma",
        phone: "+919876543210",
        userType: UserType.BUYER,
        addresses: [
          {
            label: "Home",
            addressLine1: "12 MG Road",
            city: "Bengaluru",
            state: "Karnataka",
            pincode: "560001",
          },
          {
            label: "Office",
            addressLine1: "45 Anna Salai",
            city: "Chennai",
            pincode: "600001",
            isSelected: "true",
          },
        ],
      },
      { type: "body", metatype: CompleteProfileRequestDto },
    );

    const res = await authController.completeProfile(validatedDto);

    expect(res.accessToken).toBe("mock-jwt-token");
    expect(res.user.zipcode).toBe("600001");
    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "ananya@example.com",
          zipcode: "600001",
          addresses: {
            create: [
              expect.objectContaining({
                label: "Home",
                recipientName: "Ananya Sharma",
                phone: "+919876543210",
                addressLine1: "12 MG Road",
                zipcode: "560001",
                country: "India",
                isDefault: false,
              }),
              expect.objectContaining({
                label: "Office",
                addressLine1: "45 Anna Salai",
                zipcode: "600001",
                country: "India",
                isDefault: true,
              }),
            ],
          },
        }),
      }),
    );

    expect(res.user.addresses).toHaveLength(2);
    expect(res.user.addresses![0]).toMatchObject({
      zipcode: "560001",
      pincode: "560001",
      isDefault: false,
      isSelected: false,
      country: "India",
      countryCode: "IN",
      currency: { symbol: "₹", code: "INR" },
    });
    expect(res.user.addresses![1]).toMatchObject({
      zipcode: "600001",
      isDefault: true,
      isSelected: true,
      countryCode: "IN",
    });
  });

  it("supports flat single-address fields alongside legacy complete-profile payloads", async () => {
    const flatDto = await pipe.transform(
      {
        email: "alice@example.com",
        name: "Alice",
        phone: "+15551234567",
        userType: UserType.BUYER,
        label: "Apartment",
        addressLine1: "350 5th Ave",
        city: "New York",
        pincode: "10001",
      },
      { type: "body", metatype: CompleteProfileRequestDto },
    );

    const flatRes = await authController.completeProfile(flatDto);
    expect(flatRes.user.zipcode).toBe("10001");
    expect(flatRes.user.addresses).toHaveLength(1);
    expect(flatRes.user.addresses![0]).toMatchObject({
      label: "Apartment",
      addressLine1: "350 5th Ave",
      zipcode: "10001",
      country: "United States",
      countryCode: "US",
      isDefault: true,
      currency: { symbol: "$", code: "USD" },
    });

    // Legacy caller without address details still works seamlessly
    const legacyDto = await pipe.transform(
      {
        email: "legacy@example.com",
        name: "Legacy User",
        phone: "+919999999999",
        zipcode: "560001",
        userType: UserType.BUYER,
      },
      { type: "body", metatype: CompleteProfileRequestDto },
    );
    const legacyRes = await authController.completeProfile(legacyDto);
    expect(legacyRes.user.zipcode).toBe("560001");
    expect(legacyRes.user.addresses).toEqual([]);
  });

  it("rejects invalid addresses or missing zipcode before creating user, and appends addresses in updateProfile", async () => {
    await expect(
      authService.completeProfile("bad@example.com", {
        name: "Bad User",
        phone: "+911234567890",
        userType: UserType.BUYER,
        addresses: [{ addressLine1: "", pincode: "560001" } as any],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.user.create).not.toHaveBeenCalled();

    await expect(
      authService.completeProfile("nozip@example.com", {
        name: "No Zip",
        phone: "+911234567890",
        userType: UserType.BUYER,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.user.create).not.toHaveBeenCalled();

    prisma.user.findUnique.mockResolvedValueOnce({ id: 42, email: "dup@example.com" });
    await expect(
      authService.completeProfile("dup@example.com", {
        name: "Dup",
        phone: "123",
        zipcode: "560001",
        userType: UserType.BUYER,
      }),
    ).rejects.toThrow(ConflictException);

    // updateProfile preserves existing default when adding an additional non-default address
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 42,
      name: "Ananya Sharma",
      phone: "+919876543210",
      zipcode: "600001",
      userType: UserType.BUYER,
    });
    prisma.user.update.mockResolvedValueOnce({
      id: 42,
      name: "Ananya Sharma",
      phone: "+919876543210",
      zipcode: "600001",
      userType: UserType.BUYER,
      addresses: [
        {
          id: 2,
          userId: 42,
          zipcode: "600001",
          country: "India",
          isDefault: true,
        },
        {
          id: 3,
          userId: 42,
          zipcode: "560001",
          country: "India",
          isDefault: false,
        },
      ],
    });

    const updated = await authService.updateProfile(42, {
      addresses: [
        {
          label: "Parents",
          addressLine1: "77 Indiranagar",
          pincode: "560001",
        },
      ],
    });

    expect(prisma.userAddress.updateMany).not.toHaveBeenCalled();
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          addresses: {
            create: [
              expect.objectContaining({
                label: "Parents",
                addressLine1: "77 Indiranagar",
                zipcode: "560001",
                isDefault: false,
              }),
            ],
          },
        }),
      }),
    );
    expect(updated.user.addresses).toHaveLength(2);
  });
});
