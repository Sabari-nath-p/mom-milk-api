-- CreateTable
CREATE TABLE `banners` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(191) NOT NULL,
    `subtitle` VARCHAR(191) NULL,
    `imageUrl` TEXT NOT NULL,
    `mobileImageUrl` TEXT NULL,
    `placement` ENUM('HOME', 'ECOM', 'MARKETPLACE', 'REQUESTS', 'POPUP', 'ALL') NOT NULL DEFAULT 'HOME',
    `targetType` ENUM('NONE', 'EXTERNAL_URL', 'PRODUCT', 'VENDOR', 'CATEGORY', 'MARKETPLACE_LISTING', 'SCREEN') NOT NULL DEFAULT 'NONE',
    `actionUrl` TEXT NULL,
    `targetId` INTEGER NULL,
    `targetUserType` ENUM('DONOR', 'BUYER', 'ADMIN') NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `startDate` DATETIME(3) NULL,
    `endDate` DATETIME(3) NULL,
    `impressions` INTEGER NOT NULL DEFAULT 0,
    `clicks` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `banners_isActive_placement_sortOrder_idx`(`isActive`, `placement`, `sortOrder`),
    INDEX `banners_startDate_endDate_idx`(`startDate`, `endDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
