import { Module } from "@nestjs/common";
import { UploadsModule } from "../uploads/uploads.module";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { JwtStrategy } from "./strategies/jwt.strategy";
import { VendorGuard } from "./guards/vendor.guard";
import { PrismaModule } from "../prisma/prisma.module";
import { MailModule } from "../mail/mail.module";
import { FirebaseModule } from "../firebase/firebase.module";
import { RequestModule } from "../requests/requests.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { UsersModule } from "../users/users.module";

@Module({
  imports: [
    PrismaModule,
    PassportModule,
    MailModule,
    FirebaseModule,
    RequestModule,
    UploadsModule,
    NotificationsModule,
    UsersModule,
    JwtModule.register({
      secret: process.env.JWT_SECRET || "your-secret-key",
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, VendorGuard],
  exports: [AuthService, JwtModule, VendorGuard],
})
export class AuthModule {}
