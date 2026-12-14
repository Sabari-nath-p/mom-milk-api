import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { MailModule } from "../mail/mail.module";
import { FirebaseModule } from "../firebase/firebase.module";
import { NotificationsService } from "./notifications.service";

@Module({
  imports: [PrismaModule, MailModule, FirebaseModule],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
