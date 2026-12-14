-- AlterTable
ALTER TABLE `ecom_products`
    ADD COLUMN `impressions` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `views` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `addToCartCount` INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `ecom_product_daily_stats` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `productId` INTEGER NOT NULL,
    `vendorId` INTEGER NOT NULL,
    `date` DATE NOT NULL,
    `impressions` INTEGER NOT NULL DEFAULT 0,
    `views` INTEGER NOT NULL DEFAULT 0,
    `addToCarts` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ecom_product_daily_stats_productId_date_key`(`productId`, `date`),
    INDEX `ecom_product_daily_stats_vendorId_date_idx`(`vendorId`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ecom_product_daily_stats` ADD CONSTRAINT `ecom_product_daily_stats_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `ecom_products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ecom_product_daily_stats` ADD CONSTRAINT `ecom_product_daily_stats_vendorId_fkey` FOREIGN KEY (`vendorId`) REFERENCES `vendors`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
