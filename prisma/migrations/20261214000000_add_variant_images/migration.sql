-- AlterTable
ALTER TABLE `ecom_product_images`
    ADD COLUMN `variantId` INTEGER NULL;

-- CreateIndex
CREATE INDEX `ecom_product_images_variantId_idx` ON `ecom_product_images`(`variantId`);

-- AddForeignKey
ALTER TABLE `ecom_product_images` ADD CONSTRAINT `ecom_product_images_variantId_fkey` FOREIGN KEY (`variantId`) REFERENCES `ecom_product_variants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
