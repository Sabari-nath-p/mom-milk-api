import { Module } from "@nestjs/common";
import { UsersService } from "./users.service";
import { UserAddressesService } from "./user-addresses.service";
import { UsersController } from "./users.controller";
import { PrismaModule } from "../prisma/prisma.module";
import { UploadsModule } from "../uploads/uploads.module";
import { RequestModule } from "../requests/requests.module";
import { NotificationsModule } from "../notifications/notifications.module";

@Module({
  imports: [PrismaModule, UploadsModule, RequestModule, NotificationsModule],
  controllers: [UsersController],
  providers: [UsersService, UserAddressesService],
  exports: [UsersService, UserAddressesService],
})
export class UsersModule {}
