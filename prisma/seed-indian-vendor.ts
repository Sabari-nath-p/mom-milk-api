import { PrismaClient, ProductApprovalStatus, UserType, VendorApprovalStatus } from "@prisma/client";
import { PasswordUtil } from "../src/auth/utils/password.util";

const prisma = new PrismaClient();

interface SeedVariant {
  name: string;
  sku: string;
  price: number;
  stock: number;
  attributes: Record<string, string>;
  imageUrl?: string;
}

interface SeedProduct {
  name: string;
  sku: string;
  category: string;
  brand: string;
  description: string;
  basePrice: number;
  compareAtPrice?: number;
  stock: number;
  hasVariants: boolean;
  tags: string[];
  zipcode: string;
  images: { url: string; altText: string; isPrimary: boolean; sortOrder: number }[];
  variants?: SeedVariant[];
}

async function main() {
  console.log("Seeding India country, zipcodes, vendor, and e-commerce products...");

  // 1. Ensure India country master record exists and is active
  await prisma.country.upsert({
    where: { code: "IN" },
    update: {
      name: "India",
      iso3: "IND",
      currencyCode: "INR",
      currencySymbol: "₹",
      phoneCode: "+91",
      requiresPostalCode: true,
      postalCodeRegex: "^[1-9][0-9]{5}$",
      postalCodeExample: "600001",
      adminDivisionLabel: "State",
      isActive: true,
    },
    create: {
      code: "IN",
      iso3: "IND",
      name: "India",
      currencyCode: "INR",
      currencySymbol: "₹",
      phoneCode: "+91",
      requiresPostalCode: true,
      postalCodeRegex: "^[1-9][0-9]{5}$",
      postalCodeExample: "600001",
      adminDivisionLabel: "State",
      isActive: true,
    },
  });

  // 2. Ensure common Indian postal codes exist for distance & currency lookup
  const indianZipcodes = [
    { zipcode: "600001", placeName: "Chennai, Tamil Nadu", regionCode: "TN", latitude: 13.0827, longitude: 80.2707 },
    { zipcode: "560001", placeName: "Bengaluru, Karnataka", regionCode: "KA", latitude: 12.9716, longitude: 77.5946 },
    { zipcode: "400001", placeName: "Mumbai, Maharashtra", regionCode: "MH", latitude: 18.9388, longitude: 72.8354 },
    { zipcode: "110001", placeName: "New Delhi, Delhi", regionCode: "DL", latitude: 28.6328, longitude: 77.2197 },
  ];

  for (const zip of indianZipcodes) {
    await prisma.zipCode.upsert({
      where: { country_zipcode: { country: "India", zipcode: zip.zipcode } },
      update: {
        countryCode: "IN",
        regionCode: zip.regionCode,
        placeName: zip.placeName,
        latitude: zip.latitude,
        longitude: zip.longitude,
      },
      create: {
        country: "India",
        countryCode: "IN",
        regionCode: zip.regionCode,
        zipcode: zip.zipcode,
        placeName: zip.placeName,
        latitude: zip.latitude,
        longitude: zip.longitude,
      },
    });
  }

  // 3. Create or locate the Indian vendor user & vendor profile
  const vendorEmail = "india.vendor@momsmilk.com";
  const user = await prisma.user.upsert({
    where: { email: vendorEmail },
    update: {
      name: "Ananya Care India",
      phone: "+919840012345",
      zipcode: "600001",
      isNew: false,
      isActive: true,
    },
    create: {
      name: "Ananya Care India",
      email: vendorEmail,
      phone: "+919840012345",
      zipcode: "600001",
      userType: UserType.BUYER,
      isNew: false,
      isActive: true,
      language: "English",
    },
  });

  const passwordHash = PasswordUtil.hashPassword("Vendor@123");
  const serializedDescription = PasswordUtil.serializeVendorDescription(
    "Trusted Indian maternity and baby care store based in Chennai shipping pan-India.",
    passwordHash,
  );

  let vendor = await prisma.vendor.findUnique({ where: { userId: user.id } });
  if (!vendor) {
    vendor = await prisma.vendor.create({
      data: {
        userId: user.id,
        storeName: "MomCare India Store",
        description: serializedDescription,
        logoUrl: "https://images.unsplash.com/photo-1515488042361-ee00e0ddd4e4?w=400",
        zipcode: "600001",
        address: "42 Anna Salai, T. Nagar",
        cityName: "Chennai",
        regionCode: "TN",
        primaryCountryCode: "IN",
        isVerified: true,
        isActive: true,
        approvalStatus: VendorApprovalStatus.APPROVED,
      },
    });
  }

  await prisma.vendorMarket.upsert({
    where: { vendorId_countryCode: { vendorId: vendor.id, countryCode: "IN" } },
    update: {
      isActive: true,
      isPrimary: true,
      defaultCurrency: "INR",
    },
    create: {
      vendorId: vendor.id,
      countryCode: "IN",
      isActive: true,
      isPrimary: true,
      defaultCurrency: "INR",
    },
  });

  // 4. Seed Indian vendor products (idempotent by vendorId + sku)
  const products: SeedProduct[] = [
    {
      name: "Electric Dual Breast Pump Pro",
      sku: "IN-MC-PUMP-001",
      category: "FEEDING",
      brand: "MomCare India",
      description:
        "Quiet rechargeable dual electric breast pump with soft silicone massage cushion, LED display, and USB-C fast charging.",
      basePrice: 4499,
      compareAtPrice: 5499,
      stock: 0,
      hasVariants: true,
      tags: ["pump", "breastfeeding", "electric", "india"],
      zipcode: "600001",
      images: [
        {
          url: "https://images.unsplash.com/photo-1584839404042-8bc21d240e9e?w=800",
          altText: "Electric Dual Breast Pump Pro",
          isPrimary: true,
          sortOrder: 0,
        },
      ],
      variants: [
        {
          name: "24mm Standard Flange",
          sku: "IN-MC-PUMP-001-24",
          price: 4499,
          stock: 15,
          attributes: { flangeSize: "24mm", color: "Pearl White" },
          imageUrl: "https://images.unsplash.com/photo-1584839404042-8bc21d240e9e?w=800",
        },
        {
          name: "27mm Wide Flange",
          sku: "IN-MC-PUMP-001-27",
          price: 4699,
          stock: 12,
          attributes: { flangeSize: "27mm", color: "Pearl White" },
          imageUrl: "https://images.unsplash.com/photo-1584839404042-8bc21d240e9e?w=800",
        },
      ],
    },
    {
      name: "Silicone Anti-Colic Feeding Bottle Set (Pack of 3)",
      sku: "IN-MC-BOTTLE-002",
      category: "FEEDING",
      brand: "MomCare India",
      description:
        "BPA-free food-grade soft silicone anti-colic baby feeding bottles (150ml, 240ml, 240ml) designed for natural latch.",
      basePrice: 899,
      compareAtPrice: 1199,
      stock: 40,
      hasVariants: false,
      tags: ["bottle", "feeding", "anti-colic", "bpa-free"],
      zipcode: "600001",
      images: [
        {
          url: "https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?w=800",
          altText: "Silicone Anti-Colic Feeding Bottle Set",
          isPrimary: true,
          sortOrder: 0,
        },
      ],
    },
    {
      name: "Organic Muslin Newborn Swaddle & Romper Gift Set",
      sku: "IN-MC-SWADDLE-003",
      category: "CLOTHING",
      brand: "LittleCotton IN",
      description:
        "100% GOTS-certified Indian organic cotton muslin swaddle wrap paired with a breathable front-open newborn romper.",
      basePrice: 1299,
      compareAtPrice: 1599,
      stock: 0,
      hasVariants: true,
      tags: ["muslin", "clothing", "swaddle", "organic cotton"],
      zipcode: "600001",
      images: [
        {
          url: "https://images.unsplash.com/photo-1522771930-78848d9293e8?w=800",
          altText: "Organic Muslin Swaddle Gift Set",
          isPrimary: true,
          sortOrder: 0,
        },
      ],
      variants: [
        {
          name: "0-3 Months (Mint)",
          sku: "IN-MC-SWADDLE-003-03M",
          price: 1299,
          stock: 25,
          attributes: { ageGroup: "0-3 Months", color: "Mint" },
        },
        {
          name: "3-6 Months (Warm Ivory)",
          sku: "IN-MC-SWADDLE-003-36M",
          price: 1399,
          stock: 20,
          attributes: { ageGroup: "3-6 Months", color: "Warm Ivory" },
        },
      ],
    },
    {
      name: "Gentle Herbal Baby Wash & Bamboo Hooded Towel Combo",
      sku: "IN-MC-BATH-004",
      category: "BATH",
      brand: "MomCare India",
      description:
        "Tear-free neem & calendula baby wash (300ml) bundled with an ultra-soft absorbent bamboo hooded bath towel.",
      basePrice: 749,
      compareAtPrice: 999,
      stock: 35,
      hasVariants: false,
      tags: ["bath", "towel", "baby wash", "bamboo"],
      zipcode: "600001",
      images: [
        {
          url: "https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?w=800",
          altText: "Baby Wash and Bamboo Hooded Towel",
          isPrimary: true,
          sortOrder: 0,
        },
      ],
    },
    {
      name: "Wooden Montessori Sensory Rattle Toy Set",
      sku: "IN-MC-TOY-005",
      category: "TOYS",
      brand: "CraftKiddo",
      description:
        "Handcrafted Channapatna-inspired smooth beechwood rattles coated in child-safe vegetable dyes for infant motor skills.",
      basePrice: 649,
      compareAtPrice: 799,
      stock: 30,
      hasVariants: false,
      tags: ["toys", "montessori", "wooden", "rattle"],
      zipcode: "600001",
      images: [
        {
          url: "https://images.unsplash.com/photo-1515488764279-beab7e07c716?w=800",
          altText: "Wooden Montessori Sensory Rattle Toy Set",
          isPrimary: true,
          sortOrder: 0,
        },
      ],
    },
    {
      name: "Compact Travel Baby Stroller Lightweight Fold",
      sku: "IN-MC-STROLLER-006",
      category: "STROLLERS",
      brand: "MomCare India",
      description:
        "Cabin-friendly one-hand fold baby stroller with 5-point safety harness, UPF 50+ canopy, and shock-absorbing wheels.",
      basePrice: 6999,
      compareAtPrice: 8499,
      stock: 8,
      hasVariants: false,
      tags: ["stroller", "travel", "lightweight", "pram"],
      zipcode: "600001",
      images: [
        {
          url: "https://images.unsplash.com/photo-1591088398332-8a7791972843?w=800",
          altText: "Compact Travel Baby Stroller",
          isPrimary: true,
          sortOrder: 0,
        },
      ],
    },
  ];

  for (const item of products) {
    const existing = await prisma.ecomProduct.findFirst({
      where: { vendorId: vendor.id, sku: item.sku },
    });

    if (existing) {
      await prisma.productMarket.upsert({
        where: { productId_countryCode: { productId: existing.id, countryCode: "IN" } },
        update: {
          price: item.basePrice.toFixed(2),
          ...(item.compareAtPrice !== undefined && {
            compareAtPrice: item.compareAtPrice.toFixed(2),
          }),
          currency: "INR",
          isActive: true,
          isAvailable: true,
          approvalStatus: ProductApprovalStatus.APPROVED,
        },
        create: {
          productId: existing.id,
          countryCode: "IN",
          price: item.basePrice.toFixed(2),
          ...(item.compareAtPrice !== undefined && {
            compareAtPrice: item.compareAtPrice.toFixed(2),
          }),
          currency: "INR",
          isActive: true,
          isAvailable: true,
          approvalStatus: ProductApprovalStatus.APPROVED,
          minOrderQty: 1,
          maxOrderQty: 10,
        },
      });
      console.log(`- Skipped existing product ${item.sku} (#${existing.id}), ensured IN market`);
      continue;
    }

    const created = await prisma.$transaction(async (tx) => {
      const product = await tx.ecomProduct.create({
        data: {
          vendorId: vendor.id,
          category: item.category,
          originCountryCode: "IN",
          name: item.name,
          description: item.description,
          brand: item.brand,
          sku: item.sku,
          basePrice: item.basePrice,
          stock: item.stock,
          hasVariants: item.hasVariants,
          isActive: true,
          approvalStatus: ProductApprovalStatus.APPROVED,
          zipcode: item.zipcode,
          tags: JSON.stringify(item.tags),
          images: {
            create: item.images,
          },
          markets: {
            create: {
              countryCode: "IN",
              price: item.basePrice.toFixed(2),
              ...(item.compareAtPrice !== undefined && {
                compareAtPrice: item.compareAtPrice.toFixed(2),
              }),
              currency: "INR",
              isActive: true,
              isAvailable: true,
              approvalStatus: ProductApprovalStatus.APPROVED,
              minOrderQty: 1,
              maxOrderQty: 10,
            },
          },
        },
      });

      if (item.variants && item.variants.length > 0) {
        for (const variant of item.variants) {
          await tx.ecomProductVariant.create({
            data: {
              productId: product.id,
              name: variant.name,
              sku: variant.sku,
              price: variant.price,
              stock: variant.stock,
              attributes: JSON.stringify(variant.attributes),
              isActive: true,
              ...(variant.imageUrl && {
                images: {
                  create: [
                    {
                      productId: product.id,
                      url: variant.imageUrl,
                      altText: `${item.name} - ${variant.name}`,
                      isPrimary: true,
                      sortOrder: 0,
                    },
                  ],
                },
              }),
            },
          });
        }
      }

      return product;
    });

    console.log(`+ Seeded product "${created.name}" (#${created.id}, sku=${created.sku})`);
  }

  console.log(
    `Done! Vendor Store: "${vendor.storeName}" (vendorId=${vendor.id}, login=${vendorEmail} / Vendor@123)`,
  );
}

main()
  .catch((err) => {
    console.error("Failed to seed Indian vendor & products:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
