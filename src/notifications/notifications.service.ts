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
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly firebaseService: FirebaseService,
  ) {}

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
        },
      });

      // 3. Gather unique zipcodes and batch-resolve coordinates
      const uniqueZips = [
        ...new Set(users.map((u) => u.zipcode).filter(Boolean)),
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
        const userCoords = zipMap.get(user.zipcode);
        if (!userCoords) continue;

        const distance = this.haversineKm(
          sourceLocation.latitude,
          sourceLocation.longitude,
          userCoords.latitude,
          userCoords.longitude,
        );

        if (distance > maxDistanceKm) continue;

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
