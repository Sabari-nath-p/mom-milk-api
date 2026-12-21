import { UserType } from "@prisma/client";
import { AuthService } from "../auth/auth.service";
import { UsersService } from "../users/users.service";
import { NotificationsService } from "./notifications.service";

const flushPromises = () => new Promise((resolve) => setImmediate(resolve));

describe("New Donor Registration Notifications (Buyers Within 50 km)", () => {
  const zipCoords: Record<
    string,
    { zipcode: string; latitude: number; longitude: number }
  > = {
    // New donor: Chennai
    "600001": { zipcode: "600001", latitude: 13.0827, longitude: 80.2707 },
    // ~9 km away: Adyar (inside 50 km)
    "600020": { zipcode: "600020", latitude: 13.0068, longitude: 80.2574 },
    // ~67 km away: Kanchipuram (outside 50 km)
    "631501": { zipcode: "631501", latitude: 12.8342, longitude: 79.7036 },
    // ~290 km away: Bengaluru (outside 50 km)
    "560001": { zipcode: "560001", latitude: 12.9716, longitude: 77.5946 },
  };

  it("notifies only buyers within 50 km via in-app, email, and push using selected address zipcode", async () => {
    const prisma: any = {
      zipCode: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          return zipCoords[where.zipcode] ?? null;
        }),
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          return where.zipcode.in
            .map((z: string) => zipCoords[z])
            .filter(Boolean);
        }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 2,
            name: "Buyer 9km",
            email: "buyer9@example.com",
            zipcode: "560001", // legacy profile far away
            fcmToken: "fcm-buyer-9",
            addresses: [{ zipcode: "600020" }], // selected address ~9 km away
          },
          {
            id: 3,
            name: "Buyer 67km",
            email: "buyer67@example.com",
            zipcode: "631501", // outside 50 km
            fcmToken: "fcm-buyer-67",
            addresses: [],
          },
          {
            id: 4,
            name: "Buyer 290km",
            email: "far@example.com",
            zipcode: "560001",
            fcmToken: "fcm-far",
            addresses: [],
          },
        ]),
      },
      requestNotification: {
        create: jest.fn().mockResolvedValue({ id: 100 }),
      },
    };

    const mailService: any = {
      sendEmail: jest.fn().mockResolvedValue(undefined),
    };
    const firebaseService: any = {
      sendNotification: jest.fn().mockResolvedValue(undefined),
    };

    const notificationsService = new NotificationsService(
      prisma,
      mailService,
      firebaseService,
    );

    await notificationsService.notifyNearbyUsersOfNewDonor(
      10,
      "Priya",
      "600001",
    );

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userType: { in: [UserType.BUYER] },
          isActive: true,
          id: { not: 10 },
        },
      }),
    );

    expect(prisma.requestNotification.create).toHaveBeenCalledTimes(1);
    expect(prisma.requestNotification.create).toHaveBeenCalledWith({
      data: {
        userId: 2,
        title: "New Donor Nearby",
        message: "Priya joined Mom's Milk within 50 km of your area",
        type: "NEW_DONOR",
      },
    });
    expect(mailService.sendEmail).toHaveBeenCalledTimes(1);
    expect(mailService.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "buyer9@example.com",
        subject: "New Donor Available Within 50 km",
      }),
    );
    expect(firebaseService.sendNotification).toHaveBeenCalledTimes(1);
    expect(firebaseService.sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "fcm-buyer-9",
        data: expect.objectContaining({
          type: "NEW_DONOR",
          donorId: "10",
        }),
      }),
    );
  });

  it("triggers alert only on new donor registration (completeProfile and UsersService.create), not updateProfile", async () => {
    const notificationsService: any = {
      notifyNearbyUsers: jest.fn().mockResolvedValue(undefined),
      notifyNearbyUsersOfNewDonor: jest.fn().mockResolvedValue(undefined),
    };

    const prisma: any = {
      user: {
        findUnique: jest.fn().mockResolvedValueOnce(null),
        create: jest.fn().mockResolvedValue({
          id: 10,
          name: "Priya",
          email: "priya@example.com",
          phone: "+919876543210",
          zipcode: "600001",
          userType: UserType.DONOR,
          addresses: [],
        }),
        update: jest.fn().mockResolvedValue({
          id: 11,
          name: "Kavya",
          email: "kavya@example.com",
          zipcode: "600001",
          userType: UserType.DONOR,
          addresses: [],
        }),
      },
      userAddress: { count: jest.fn().mockResolvedValue(0) },
    };

    const geoService: any = {
      getZipCodeCoordinates: jest.fn().mockResolvedValue({
        latitude: 13.0827,
        longitude: 80.2707,
        country: "India",
        placeName: "Chennai",
      }),
    };
    const jwtService: any = { sign: jest.fn().mockReturnValue("jwt") };
    const mailService: any = {
      sendZipcodeNotFoundEmail: jest.fn().mockResolvedValue(undefined),
    };

    const authService = new AuthService(
      prisma,
      jwtService,
      mailService,
      {} as any,
      geoService,
      notificationsService,
      {} as any,
    );

    await authService.completeProfile("priya@example.com", {
      name: "Priya",
      phone: "+919876543210",
      zipcode: "600001",
      userType: UserType.DONOR,
    });
    await flushPromises();
    expect(notificationsService.notifyNearbyUsersOfNewDonor).toHaveBeenCalledWith(
      10,
      "Priya",
      "600001",
    );

    // updateProfile must NOT trigger new donor registration alert
    notificationsService.notifyNearbyUsersOfNewDonor.mockClear();
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 11,
      name: "Kavya",
      phone: "+919876543211",
      zipcode: "600001",
      userType: UserType.BUYER,
    });
    await authService.updateProfile(11, { userType: UserType.DONOR });
    await flushPromises();
    expect(
      notificationsService.notifyNearbyUsersOfNewDonor,
    ).not.toHaveBeenCalled();

    // Direct UsersService.create for DONOR registration triggers alert
    notificationsService.notifyNearbyUsersOfNewDonor.mockClear();
    const usersService = new UsersService(
      prisma,
      undefined,
      notificationsService,
    );
    await usersService.create({
      name: "Priya",
      email: "priya2@example.com",
      phone: "+919876543210",
      zipcode: "600001",
      userType: UserType.DONOR as any,
      description: "Healthy donor",
      babyDeliveryDate: "2026-06-01T00:00:00.000Z",
    });
    await flushPromises();
    expect(notificationsService.notifyNearbyUsersOfNewDonor).toHaveBeenCalledWith(
      10,
      "Priya",
      "600001",
    );
  });
});
