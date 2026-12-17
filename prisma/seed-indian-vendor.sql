-- ============================================================================
-- Seed script: India country, zipcodes, Indian vendor store & 6 e-com products
-- Safe & idempotent: can be run directly against MySQL after migrations.
-- Vendor login credentials seeded: india.vendor@momsmilk.com / Vendor@123
-- ============================================================================

-- 1. India Country Master Record
INSERT INTO `countries` (
  `code`, `iso3`, `name`, `currencyCode`, `currencySymbol`, `phoneCode`,
  `requiresPostalCode`, `postalCodeRegex`, `postalCodeExample`,
  `adminDivisionLabel`, `isActive`, `createdAt`, `updatedAt`
)
VALUES (
  'IN', 'IND', 'India', 'INR', '₹', '+91',
  true, '^[1-9][0-9]{5}$', '600001',
  'State', true, NOW(3), NOW(3)
)
ON DUPLICATE KEY UPDATE
  `name` = VALUES(`name`),
  `iso3` = VALUES(`iso3`),
  `currencyCode` = VALUES(`currencyCode`),
  `currencySymbol` = VALUES(`currencySymbol`),
  `phoneCode` = VALUES(`phoneCode`),
  `isActive` = true,
  `updatedAt` = NOW(3);

-- 2. Common Indian ZipCodes (Chennai, Bengaluru, Mumbai, New Delhi)
INSERT INTO `zip_codes` (`country`, `countryCode`, `regionCode`, `zipcode`, `placeName`, `latitude`, `longitude`, `isRemoteArea`, `createdAt`, `updatedAt`)
VALUES
  ('India', 'IN', 'TN', '600001', 'Chennai, Tamil Nadu', 13.0827, 80.2707, false, NOW(3), NOW(3)),
  ('India', 'IN', 'KA', '560001', 'Bengaluru, Karnataka', 12.9716, 77.5946, false, NOW(3), NOW(3)),
  ('India', 'IN', 'MH', '400001', 'Mumbai, Maharashtra', 18.9388, 72.8354, false, NOW(3), NOW(3)),
  ('India', 'IN', 'DL', '110001', 'New Delhi, Delhi', 28.6328, 77.2197, false, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE
  `countryCode` = VALUES(`countryCode`),
  `regionCode` = VALUES(`regionCode`),
  `placeName` = VALUES(`placeName`),
  `updatedAt` = NOW(3);

-- 3. Vendor User & Vendor Store (Chennai, India)
INSERT IGNORE INTO `users` (`name`, `email`, `phone`, `zipcode`, `userType`, `isNew`, `isActive`, `language`, `createdAt`, `updatedAt`)
VALUES ('Ananya Care India', 'india.vendor@momsmilk.com', '+919840012345', '600001', 'BUYER', false, true, 'English', NOW(3), NOW(3));

SELECT `id` INTO @vendor_user_id FROM `users` WHERE `email` = 'india.vendor@momsmilk.com' LIMIT 1;

INSERT IGNORE INTO `vendors` (
  `userId`, `storeName`, `description`, `logoUrl`, `zipcode`, `address`,
  `cityName`, `regionCode`, `primaryCountryCode`, `isVerified`, `isActive`,
  `approvalStatus`, `createdAt`, `updatedAt`
)
VALUES (
  @vendor_user_id,
  'MomCare India Store',
  '{"__isVendorMeta":true,"bio":"Trusted Indian maternity and baby care store based in Chennai shipping pan-India.","passwordHash":"a1b2c3d4e5f60718293a4b5c6d7e8f90:1444c011eea371075fb0f968731a81901027f331706444f70d6e8f5e68554180be2fa7f566031f424a5dc25c2ab0e7f0e5352a3148e650562a66bd20887995ab"}',
  'https://images.unsplash.com/photo-1515488042361-ee00e0ddd4e4?w=400',
  '600001',
  '42 Anna Salai, T. Nagar',
  'Chennai',
  'TN',
  'IN',
  true,
  true,
  'APPROVED',
  NOW(3),
  NOW(3)
);

SELECT `id` INTO @vendor_id FROM `vendors` WHERE `userId` = @vendor_user_id LIMIT 1;

INSERT INTO `vendor_markets` (`vendorId`, `countryCode`, `isActive`, `isPrimary`, `defaultCurrency`, `createdAt`, `updatedAt`)
VALUES (@vendor_id, 'IN', true, true, 'INR', NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE `isActive` = true, `isPrimary` = true, `defaultCurrency` = 'INR', `updatedAt` = NOW(3);

-- 4. Product 1: Electric Dual Breast Pump Pro (with 2 variants)
INSERT INTO `ecom_products` (`vendorId`, `category`, `originCountryCode`, `name`, `description`, `brand`, `sku`, `basePrice`, `stock`, `hasVariants`, `isActive`, `approvalStatus`, `zipcode`, `tags`, `createdAt`, `updatedAt`)
SELECT @vendor_id, 'FEEDING', 'IN', 'Electric Dual Breast Pump Pro',
       'Quiet rechargeable dual electric breast pump with soft silicone massage cushion, LED display, and USB-C fast charging.',
       'MomCare India', 'IN-MC-PUMP-001', 4499, 0, true, true, 'APPROVED', '600001',
       '["pump","breastfeeding","electric","india"]', NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-PUMP-001');

SELECT `id` INTO @p1_id FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-PUMP-001' LIMIT 1;

INSERT INTO `ecom_product_images` (`productId`, `variantId`, `url`, `altText`, `isPrimary`, `sortOrder`, `createdAt`, `updatedAt`)
SELECT @p1_id, NULL, 'https://images.unsplash.com/photo-1584839404042-8bc21d240e9e?w=800', 'Electric Dual Breast Pump Pro', true, 0, NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_product_images` WHERE `productId` = @p1_id AND `variantId` IS NULL);

INSERT INTO `ecom_product_variants` (`productId`, `name`, `sku`, `price`, `stock`, `attributes`, `isActive`, `createdAt`, `updatedAt`)
SELECT @p1_id, '24mm Standard Flange', 'IN-MC-PUMP-001-24', 4499, 15, '{"flangeSize":"24mm","color":"Pearl White"}', true, NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_product_variants` WHERE `productId` = @p1_id AND `sku` = 'IN-MC-PUMP-001-24');

INSERT INTO `ecom_product_variants` (`productId`, `name`, `sku`, `price`, `stock`, `attributes`, `isActive`, `createdAt`, `updatedAt`)
SELECT @p1_id, '27mm Wide Flange', 'IN-MC-PUMP-001-27', 4699, 12, '{"flangeSize":"27mm","color":"Pearl White"}', true, NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_product_variants` WHERE `productId` = @p1_id AND `sku` = 'IN-MC-PUMP-001-27');

INSERT INTO `ecom_product_markets` (`productId`, `countryCode`, `price`, `compareAtPrice`, `currency`, `isActive`, `isAvailable`, `approvalStatus`, `minOrderQty`, `maxOrderQty`, `createdAt`, `updatedAt`)
VALUES (@p1_id, 'IN', 4499.00, 5499.00, 'INR', true, true, 'APPROVED', 1, 10, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE `price` = 4499.00, `isActive` = true, `isAvailable` = true, `approvalStatus` = 'APPROVED', `updatedAt` = NOW(3);

-- 5. Product 2: Silicone Anti-Colic Feeding Bottle Set
INSERT INTO `ecom_products` (`vendorId`, `category`, `originCountryCode`, `name`, `description`, `brand`, `sku`, `basePrice`, `stock`, `hasVariants`, `isActive`, `approvalStatus`, `zipcode`, `tags`, `createdAt`, `updatedAt`)
SELECT @vendor_id, 'FEEDING', 'IN', 'Silicone Anti-Colic Feeding Bottle Set (Pack of 3)',
       'BPA-free food-grade soft silicone anti-colic baby feeding bottles (150ml, 240ml, 240ml) designed for natural latch.',
       'MomCare India', 'IN-MC-BOTTLE-002', 899, 40, false, true, 'APPROVED', '600001',
       '["bottle","feeding","anti-colic","bpa-free"]', NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-BOTTLE-002');

SELECT `id` INTO @p2_id FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-BOTTLE-002' LIMIT 1;

INSERT INTO `ecom_product_images` (`productId`, `variantId`, `url`, `altText`, `isPrimary`, `sortOrder`, `createdAt`, `updatedAt`)
SELECT @p2_id, NULL, 'https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?w=800', 'Silicone Anti-Colic Feeding Bottle Set', true, 0, NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_product_images` WHERE `productId` = @p2_id AND `variantId` IS NULL);

INSERT INTO `ecom_product_markets` (`productId`, `countryCode`, `price`, `compareAtPrice`, `currency`, `isActive`, `isAvailable`, `approvalStatus`, `minOrderQty`, `maxOrderQty`, `createdAt`, `updatedAt`)
VALUES (@p2_id, 'IN', 899.00, 1199.00, 'INR', true, true, 'APPROVED', 1, 10, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE `price` = 899.00, `isActive` = true, `isAvailable` = true, `approvalStatus` = 'APPROVED', `updatedAt` = NOW(3);

-- 6. Product 3: Organic Muslin Newborn Swaddle & Romper Gift Set (with 2 variants)
INSERT INTO `ecom_products` (`vendorId`, `category`, `originCountryCode`, `name`, `description`, `brand`, `sku`, `basePrice`, `stock`, `hasVariants`, `isActive`, `approvalStatus`, `zipcode`, `tags`, `createdAt`, `updatedAt`)
SELECT @vendor_id, 'CLOTHING', 'IN', 'Organic Muslin Newborn Swaddle & Romper Gift Set',
       '100% GOTS-certified Indian organic cotton muslin swaddle wrap paired with a breathable front-open newborn romper.',
       'LittleCotton IN', 'IN-MC-SWADDLE-003', 1299, 0, true, true, 'APPROVED', '600001',
       '["muslin","clothing","swaddle","organic cotton"]', NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-SWADDLE-003');

SELECT `id` INTO @p3_id FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-SWADDLE-003' LIMIT 1;

INSERT INTO `ecom_product_images` (`productId`, `variantId`, `url`, `altText`, `isPrimary`, `sortOrder`, `createdAt`, `updatedAt`)
SELECT @p3_id, NULL, 'https://images.unsplash.com/photo-1522771930-78848d9293e8?w=800', 'Organic Muslin Swaddle Gift Set', true, 0, NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_product_images` WHERE `productId` = @p3_id AND `variantId` IS NULL);

INSERT INTO `ecom_product_variants` (`productId`, `name`, `sku`, `price`, `stock`, `attributes`, `isActive`, `createdAt`, `updatedAt`)
SELECT @p3_id, '0-3 Months (Mint)', 'IN-MC-SWADDLE-003-03M', 1299, 25, '{"ageGroup":"0-3 Months","color":"Mint"}', true, NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_product_variants` WHERE `productId` = @p3_id AND `sku` = 'IN-MC-SWADDLE-003-03M');

INSERT INTO `ecom_product_variants` (`productId`, `name`, `sku`, `price`, `stock`, `attributes`, `isActive`, `createdAt`, `updatedAt`)
SELECT @p3_id, '3-6 Months (Warm Ivory)', 'IN-MC-SWADDLE-003-36M', 1399, 20, '{"ageGroup":"3-6 Months","color":"Warm Ivory"}', true, NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_product_variants` WHERE `productId` = @p3_id AND `sku` = 'IN-MC-SWADDLE-003-36M');

INSERT INTO `ecom_product_markets` (`productId`, `countryCode`, `price`, `compareAtPrice`, `currency`, `isActive`, `isAvailable`, `approvalStatus`, `minOrderQty`, `maxOrderQty`, `createdAt`, `updatedAt`)
VALUES (@p3_id, 'IN', 1299.00, 1599.00, 'INR', true, true, 'APPROVED', 1, 10, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE `price` = 1299.00, `isActive` = true, `isAvailable` = true, `approvalStatus` = 'APPROVED', `updatedAt` = NOW(3);

-- 7. Product 4: Gentle Herbal Baby Wash & Bamboo Hooded Towel Combo
INSERT INTO `ecom_products` (`vendorId`, `category`, `originCountryCode`, `name`, `description`, `brand`, `sku`, `basePrice`, `stock`, `hasVariants`, `isActive`, `approvalStatus`, `zipcode`, `tags`, `createdAt`, `updatedAt`)
SELECT @vendor_id, 'BATH', 'IN', 'Gentle Herbal Baby Wash & Bamboo Hooded Towel Combo',
       'Tear-free neem & calendula baby wash (300ml) bundled with an ultra-soft absorbent bamboo hooded bath towel.',
       'MomCare India', 'IN-MC-BATH-004', 749, 35, false, true, 'APPROVED', '600001',
       '["bath","towel","baby wash","bamboo"]', NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-BATH-004');

SELECT `id` INTO @p4_id FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-BATH-004' LIMIT 1;

INSERT INTO `ecom_product_images` (`productId`, `variantId`, `url`, `altText`, `isPrimary`, `sortOrder`, `createdAt`, `updatedAt`)
SELECT @p4_id, NULL, 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?w=800', 'Baby Wash and Bamboo Hooded Towel', true, 0, NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_product_images` WHERE `productId` = @p4_id AND `variantId` IS NULL);

INSERT INTO `ecom_product_markets` (`productId`, `countryCode`, `price`, `compareAtPrice`, `currency`, `isActive`, `isAvailable`, `approvalStatus`, `minOrderQty`, `maxOrderQty`, `createdAt`, `updatedAt`)
VALUES (@p4_id, 'IN', 749.00, 999.00, 'INR', true, true, 'APPROVED', 1, 10, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE `price` = 749.00, `isActive` = true, `isAvailable` = true, `approvalStatus` = 'APPROVED', `updatedAt` = NOW(3);

-- 8. Product 5: Wooden Montessori Sensory Rattle Toy Set
INSERT INTO `ecom_products` (`vendorId`, `category`, `originCountryCode`, `name`, `description`, `brand`, `sku`, `basePrice`, `stock`, `hasVariants`, `isActive`, `approvalStatus`, `zipcode`, `tags`, `createdAt`, `updatedAt`)
SELECT @vendor_id, 'TOYS', 'IN', 'Wooden Montessori Sensory Rattle Toy Set',
       'Handcrafted Channapatna-inspired smooth beechwood rattles coated in child-safe vegetable dyes for infant motor skills.',
       'CraftKiddo', 'IN-MC-TOY-005', 649, 30, false, true, 'APPROVED', '600001',
       '["toys","montessori","wooden","rattle"]', NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-TOY-005');

SELECT `id` INTO @p5_id FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-TOY-005' LIMIT 1;

INSERT INTO `ecom_product_images` (`productId`, `variantId`, `url`, `altText`, `isPrimary`, `sortOrder`, `createdAt`, `updatedAt`)
SELECT @p5_id, NULL, 'https://images.unsplash.com/photo-1515488764279-beab7e07c716?w=800', 'Wooden Montessori Sensory Rattle Toy Set', true, 0, NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_product_images` WHERE `productId` = @p5_id AND `variantId` IS NULL);

INSERT INTO `ecom_product_markets` (`productId`, `countryCode`, `price`, `compareAtPrice`, `currency`, `isActive`, `isAvailable`, `approvalStatus`, `minOrderQty`, `maxOrderQty`, `createdAt`, `updatedAt`)
VALUES (@p5_id, 'IN', 649.00, 799.00, 'INR', true, true, 'APPROVED', 1, 10, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE `price` = 649.00, `isActive` = true, `isAvailable` = true, `approvalStatus` = 'APPROVED', `updatedAt` = NOW(3);

-- 9. Product 6: Compact Travel Baby Stroller Lightweight Fold
INSERT INTO `ecom_products` (`vendorId`, `category`, `originCountryCode`, `name`, `description`, `brand`, `sku`, `basePrice`, `stock`, `hasVariants`, `isActive`, `approvalStatus`, `zipcode`, `tags`, `createdAt`, `updatedAt`)
SELECT @vendor_id, 'STROLLERS', 'IN', 'Compact Travel Baby Stroller Lightweight Fold',
       'Cabin-friendly one-hand fold baby stroller with 5-point safety harness, UPF 50+ canopy, and shock-absorbing wheels.',
       'MomCare India', 'IN-MC-STROLLER-006', 6999, 8, false, true, 'APPROVED', '600001',
       '["stroller","travel","lightweight","pram"]', NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-STROLLER-006');

SELECT `id` INTO @p6_id FROM `ecom_products` WHERE `vendorId` = @vendor_id AND `sku` = 'IN-MC-STROLLER-006' LIMIT 1;

INSERT INTO `ecom_product_images` (`productId`, `variantId`, `url`, `altText`, `isPrimary`, `sortOrder`, `createdAt`, `updatedAt`)
SELECT @p6_id, NULL, 'https://images.unsplash.com/photo-1591088398332-8a7791972843?w=800', 'Compact Travel Baby Stroller', true, 0, NOW(3), NOW(3)
WHERE NOT EXISTS (SELECT 1 FROM `ecom_product_images` WHERE `productId` = @p6_id AND `variantId` IS NULL);

INSERT INTO `ecom_product_markets` (`productId`, `countryCode`, `price`, `compareAtPrice`, `currency`, `isActive`, `isAvailable`, `approvalStatus`, `minOrderQty`, `maxOrderQty`, `createdAt`, `updatedAt`)
VALUES (@p6_id, 'IN', 6999.00, 8499.00, 'INR', true, true, 'APPROVED', 1, 10, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE `price` = 6999.00, `isActive` = true, `isAvailable` = true, `approvalStatus` = 'APPROVED', `updatedAt` = NOW(3);
