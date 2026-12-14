-- AlterTable
ALTER TABLE `request_notifications`
    MODIFY `message` TEXT NOT NULL,
    ADD COLUMN `orderId` INTEGER NULL;

-- CreateIndex
CREATE INDEX `request_notifications_orderId_idx` ON `request_notifications`(`orderId`);

-- AddForeignKey
ALTER TABLE `request_notifications` ADD CONSTRAINT `request_notifications_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `ecom_orders`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
