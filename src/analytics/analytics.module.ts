import { Module } from "@nestjs/common";
import { AnalyticsController } from "./analytics.controller";
import { AnalyticsService } from "./analytics.service";
import { VendorAnalyticsController } from "./vendor-analytics.controller";
import { VendorAnalyticsService } from "./vendor-analytics.service";
import { PrismaModule } from "../prisma/prisma.module";
import { AuthModule } from "../auth/auth.module";

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [AnalyticsController, VendorAnalyticsController],
  providers: [AnalyticsService, VendorAnalyticsService],
  exports: [AnalyticsService, VendorAnalyticsService],
})
export class AnalyticsModule {}
