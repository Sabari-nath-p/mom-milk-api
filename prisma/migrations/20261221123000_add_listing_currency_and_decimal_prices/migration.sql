-- Add listing currency columns and switch price/originPrice to exact DECIMAL(12, 3)

-- 1. Add currency metadata columns with safe defaults
ALTER TABLE `marketplace_listings`
  ADD COLUMN `currencyCode` VARCHAR(3) NOT NULL DEFAULT 'USD',
  ADD COLUMN `currencySymbol` VARCHAR(10) NOT NULL DEFAULT '$';

-- 2. Upgrade price and originPrice from DOUBLE/FLOAT to DECIMAL(12, 3)
ALTER TABLE `marketplace_listings`
  MODIFY COLUMN `price` DECIMAL(12, 3) NOT NULL,
  MODIFY COLUMN `originPrice` DECIMAL(12, 3) NULL;

-- 3. Backfill currencyCode and currencySymbol for existing listings using zip_codes
UPDATE `marketplace_listings` ml
INNER JOIN `zip_codes` z ON ml.`zipcode` = z.`zipcode`
SET
  ml.`currencyCode` = CASE
    WHEN UPPER(TRIM(z.`country`)) IN ('IN', 'IND', 'INDIA') THEN 'INR'
    WHEN UPPER(TRIM(z.`country`)) IN ('GB', 'GBR', 'UK', 'GREAT BRITAIN', 'UNITED KINGDOM') THEN 'GBP'
    WHEN UPPER(TRIM(z.`country`)) IN ('AE', 'ARE', 'UAE', 'UNITED ARAB EMIRATES') THEN 'AED'
    WHEN UPPER(TRIM(z.`country`)) IN ('CA', 'CAN', 'CANADA') THEN 'CAD'
    WHEN UPPER(TRIM(z.`country`)) IN ('AU', 'AUS', 'AUSTRALIA') THEN 'AUD'
    WHEN UPPER(TRIM(z.`country`)) IN ('SG', 'SGP', 'SINGAPORE') THEN 'SGD'
    WHEN UPPER(TRIM(z.`country`)) IN ('DE', 'DEU', 'GERMANY', 'FR', 'FRA', 'FRANCE', 'ES', 'ESP', 'SPAIN', 'IT', 'ITA', 'ITALY', 'NL', 'NLD', 'NETHERLANDS', 'BE', 'BEL', 'BELGIUM', 'IE', 'IRL', 'IRELAND', 'PT', 'PRT', 'PORTUGAL', 'AT', 'AUT', 'AUSTRIA', 'FI', 'FIN', 'FINLAND', 'GR', 'GRC', 'GREECE') THEN 'EUR'
    WHEN UPPER(TRIM(z.`country`)) IN ('NZ', 'NZL', 'NEW ZEALAND') THEN 'NZD'
    WHEN UPPER(TRIM(z.`country`)) IN ('MY', 'MYS', 'MALAYSIA') THEN 'MYR'
    WHEN UPPER(TRIM(z.`country`)) IN ('SA', 'SAU', 'SAUDI ARABIA') THEN 'SAR'
    WHEN UPPER(TRIM(z.`country`)) IN ('QA', 'QAT', 'QATAR') THEN 'QAR'
    WHEN UPPER(TRIM(z.`country`)) IN ('KW', 'KWT', 'KUWAIT') THEN 'KWD'
    WHEN UPPER(TRIM(z.`country`)) IN ('BH', 'BHR', 'BAHRAIN') THEN 'BHD'
    WHEN UPPER(TRIM(z.`country`)) IN ('OM', 'OMN', 'OMAN') THEN 'OMR'
    WHEN UPPER(TRIM(z.`country`)) IN ('JP', 'JPN', 'JAPAN') THEN 'JPY'
    ELSE 'USD'
  END,
  ml.`currencySymbol` = CASE
    WHEN UPPER(TRIM(z.`country`)) IN ('IN', 'IND', 'INDIA') THEN '₹'
    WHEN UPPER(TRIM(z.`country`)) IN ('GB', 'GBR', 'UK', 'GREAT BRITAIN', 'UNITED KINGDOM') THEN '£'
    WHEN UPPER(TRIM(z.`country`)) IN ('AE', 'ARE', 'UAE', 'UNITED ARAB EMIRATES') THEN 'AED'
    WHEN UPPER(TRIM(z.`country`)) IN ('CA', 'CAN', 'CANADA') THEN 'CA$'
    WHEN UPPER(TRIM(z.`country`)) IN ('AU', 'AUS', 'AUSTRALIA') THEN 'A$'
    WHEN UPPER(TRIM(z.`country`)) IN ('SG', 'SGP', 'SINGAPORE') THEN 'S$'
    WHEN UPPER(TRIM(z.`country`)) IN ('DE', 'DEU', 'GERMANY', 'FR', 'FRA', 'FRANCE', 'ES', 'ESP', 'SPAIN', 'IT', 'ITA', 'ITALY', 'NL', 'NLD', 'NETHERLANDS', 'BE', 'BEL', 'BELGIUM', 'IE', 'IRL', 'IRELAND', 'PT', 'PRT', 'PORTUGAL', 'AT', 'AUT', 'AUSTRIA', 'FI', 'FIN', 'FINLAND', 'GR', 'GRC', 'GREECE') THEN '€'
    WHEN UPPER(TRIM(z.`country`)) IN ('NZ', 'NZL', 'NEW ZEALAND') THEN 'NZ$'
    WHEN UPPER(TRIM(z.`country`)) IN ('MY', 'MYS', 'MALAYSIA') THEN 'RM'
    WHEN UPPER(TRIM(z.`country`)) IN ('SA', 'SAU', 'SAUDI ARABIA') THEN 'SAR'
    WHEN UPPER(TRIM(z.`country`)) IN ('QA', 'QAT', 'QATAR') THEN 'QAR'
    WHEN UPPER(TRIM(z.`country`)) IN ('KW', 'KWT', 'KUWAIT') THEN 'KD'
    WHEN UPPER(TRIM(z.`country`)) IN ('BH', 'BHR', 'BAHRAIN') THEN 'BD'
    WHEN UPPER(TRIM(z.`country`)) IN ('OM', 'OMN', 'OMAN') THEN 'OMR'
    WHEN UPPER(TRIM(z.`country`)) IN ('JP', 'JPN', 'JAPAN') THEN '¥'
    ELSE '$'
  END;

-- 4. Index currencyCode for fast currency lookups
CREATE INDEX `marketplace_listings_currencyCode_idx` ON `marketplace_listings`(`currencyCode`);
