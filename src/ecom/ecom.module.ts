import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RequestModule } from "../requests/requests.module";
import { AuthModule } from "../auth/auth.module";
import { MailModule } from "../mail/mail.module";
import { FirebaseModule } from "../firebase/firebase.module";

// Services
import { VendorService } from "./services/vendor.service";
import { VendorMarketService } from "./services/vendor-market.service";
import { ProductMarketService } from "./services/product-market.service";
import { EcomProductsService } from "./services/ecom-products.service";
import { EcomCartService } from "./services/ecom-cart.service";
import { EcomOrdersService } from "./services/ecom-orders.service";
import { EcomReviewsService } from "./services/ecom-reviews.service";
import { EcomAnalyticsTrackerService } from "./services/ecom-analytics-tracker.service";

// Controllers
import { VendorController } from "./controllers/vendor.controller";
import { EcomProductsController } from "./controllers/ecom-products.controller";
import { EcomCartController } from "./controllers/ecom-cart.controller";
import { EcomOrdersController } from "./controllers/ecom-orders.controller";
import { EcomReviewsController } from "./controllers/ecom-reviews.controller";

@Module({
  imports: [
    PrismaModule,
    RequestModule,
    AuthModule,
    MailModule,
    FirebaseModule,
  ],
  controllers: [
    VendorController,
    EcomProductsController,
    EcomCartController,
    EcomOrdersController,
    EcomReviewsController,
  ],
  providers: [
    VendorService,
    VendorMarketService,
    ProductMarketService,
    EcomProductsService,
    EcomCartService,
    EcomOrdersService,
    EcomReviewsService,
    EcomAnalyticsTrackerService,
  ],
  exports: [
    VendorService,
    VendorMarketService,
    ProductMarketService,
    EcomOrdersService,
    EcomAnalyticsTrackerService,
  ],
})
export class EcomModule {}
