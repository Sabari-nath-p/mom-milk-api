import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import { FirebaseService } from "../firebase/firebase.service";
import { UserType } from "@prisma/client";

export interface NotifyNearbyOptions {
  /** Zipcode of the event source (new user / new listing). */
  sourceZipcode: string;
  /** Radius in km. */
  maxDistanceKm: number;
  /** Which user types to notify. */
  targetUserTypes: UserType[];
  /** Exclude a specific user (e.g. the one who triggered the event). */
  excludeUserId?: number;
  /** Email subject. */
  emailSubject: string;
  /** HTML body factory (receives the recipient's display name). */
  emailHtml: (userName: string) => string;
  /** Push notification title. */
  pushTitle: string;
  /** Push notification body. */
  pushBody: string;
  /** Additional data payload for push. */
  pushData?: Record<string, string>;
  /** Optional RequestNotification.type value to persist an in-app notification per recipient. */
  inAppType?: string;
}

@Injectable()
export class NotificationsService {
  static readonly NEW_DONOR_RADIUS_KM = 50;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly firebaseService: FirebaseService,
  ) {}

  /**
   * Notify active buyers within 50 km when a new donor registers.
   */
  async notifyNearbyUsersOfNewDonor(
    donorId: number,
    donorName: string,
    donorZipcode: string,
  ): Promise<void> {
    if (!donorZipcode) return;

    await this.notifyNearbyUsers({
      sourceZipcode: donorZipcode,
      maxDistanceKm: NotificationsService.NEW_DONOR_RADIUS_KM,
      targetUserTypes: [UserType.BUYER],
      excludeUserId: donorId,
      inAppType: "NEW_DONOR",
      emailSubject: "New Donor Available Within 50 km",
      emailHtml: (name) => `
        <h2>Good News, ${name}!</h2>
        <p>A new donor, <strong>${donorName}</strong>, has just joined Mom's Milk within 50 km of your area.</p>
        <p>Log in to your account to view their profile and connect with them.</p>
        <p>Best regards,<br>Mom's Milk Team</p>
      `,
      pushTitle: "New Donor Nearby",
      pushBody: `${donorName} joined Mom's Milk within 50 km of your area`,
      pushData: {
        type: "NEW_DONOR",
        donorId: donorId.toString(),
      },
    });
  }

  /**
   * Find all active users of the requested types within `maxDistanceKm` of
   * `sourceZipcode` and send them an email + FCM push notification.
   *
   * All errors are caught per-recipient so a single failure never aborts the
   * rest of the fan-out.
   */
  async notifyNearbyUsers(options: NotifyNearbyOptions): Promise<void> {
    const {
      sourceZipcode,
      maxDistanceKm,
      targetUserTypes,
      excludeUserId,
      emailSubject,
      emailHtml,
      pushTitle,
      pushBody,
      pushData = {},
      inAppType,
    } = options;

    try {
      // 1. Resolve source coordinates
      const sourceLocation = await this.prisma.zipCode.findUnique({
        where: { zipcode: sourceZipcode },
        select: { latitude: true, longitude: true },
      });

      if (!sourceLocation) {
        console.log(
          `[NotificationsService] Zipcode ${sourceZipcode} not found – skipping notifications`,
        );
        return;
      }

      // 2. Fetch candidate users (all active users of the target types)
      const whereClause: any = {
        userType: { in: targetUserTypes },
        isActive: true,
      };
      if (excludeUserId !== undefined) {
        whereClause.id = { not: excludeUserId };
      }

      const users = await this.prisma.user.findMany({
        where: whereClause,
        select: {
          id: true,
          name: true,
          email: true,
          zipcode: true,
          fcmToken: true,
          addresses: {
            where: { isDefault: true },
            select: { zipcode: true },
            take: 1,
          },
        },
      });

      const resolveUserZip = (user: any): string | undefined =>
        user.addresses?.[0]?.zipcode?.trim() || user.zipcode?.trim() || undefined;

      // 3. Gather unique zipcodes and batch-resolve coordinates
      const uniqueZips = [
        ...new Set(users.map((u) => resolveUserZip(u)).filter(Boolean)),
      ] as string[];

      const zipRows = await this.prisma.zipCode.findMany({
        where: { zipcode: { in: uniqueZips } },
        select: { zipcode: true, latitude: true, longitude: true },
      });

      const zipMap = new Map<string, { latitude: number; longitude: number }>();
      for (const row of zipRows) {
        zipMap.set(row.zipcode, {
          latitude: row.latitude,
          longitude: row.longitude,
        });
      }

      // 4. Fan-out notifications to nearby users
      for (const user of users) {
        const userZip = resolveUserZip(user);
        const userCoords = userZip ? zipMap.get(userZip) : undefined;
        if (!userCoords) continue;

        const distance = this.haversineKm(
          sourceLocation.latitude,
          sourceLocation.longitude,
          userCoords.latitude,
          userCoords.longitude,
        );

        if (distance > maxDistanceKm) continue;

        // In-app notification record (when requested)
        if (inAppType && this.prisma.requestNotification?.create) {
          try {
            await this.prisma.requestNotification.create({
              data: {
                userId: user.id,
                title: pushTitle,
                message: pushBody,
                type: inAppType,
              },
            });
          } catch (err) {
            console.error(
              `[NotificationsService] In-app notification failed for user ${user.id}:`,
              err,
            );
          }
        }

        // Email
        try {
          await this.mailService.sendEmail({
            to: user.email,
            subject: emailSubject,
            html: emailHtml(user.name),
          });
        } catch (err) {
          console.error(
            `[NotificationsService] Email failed for user ${user.id}:`,
            err,
          );
        }

        // Push
        if (user.fcmToken) {
          try {
            await this.firebaseService.sendNotification({
              token: user.fcmToken,
              notification: { title: pushTitle, body: pushBody },
              data: { ...pushData, distanceKm: distance.toFixed(1) },
            });
          } catch (err) {
            console.error(
              `[NotificationsService] Push failed for user ${user.id}:`,
              err,
            );
          }
        }
      }
    } catch (err) {
      console.error("[NotificationsService] notifyNearbyUsers error:", err);
    }
  }

  // ─── Haversine ─────────────────────────────────────────────────────────────

  private haversineKm(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371;
    const dLat = this.toRad(lat2 - lat1);
    const dLon = this.toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRad(lat1)) *
        Math.cos(this.toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private toRad(deg: number): number {
    return deg * (Math.PI / 180);
  }
}
