-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('REGISTERED', 'EVALUATION');

-- CreateEnum
CREATE TYPE "Diet" AS ENUM ('veg', 'jain', 'eggetarian', 'nonveg');

-- CreateEnum
CREATE TYPE "FoodKind" AS ENUM ('veg', 'egg', 'meat');

-- CreateEnum
CREATE TYPE "Allergen" AS ENUM ('peanut', 'tree_nut', 'egg', 'dairy', 'shellfish', 'gluten', 'soy');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "passwordHash" TEXT,
    "accountType" "AccountType" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Profile" (
    "userId" UUID NOT NULL,
    "city" TEXT NOT NULL,
    "deliveryAddress" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "diet" "Diet" NOT NULL,
    "allergens" "Allergen"[] NOT NULL,
    "budgetPaise" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Profile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AccessToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Restaurant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "cuisine" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "rating" DOUBLE PRECISION NOT NULL,
    "hours" TEXT NOT NULL,
    "open" BOOLEAN NOT NULL,
    "priceBand" INTEGER NOT NULL,

    CONSTRAINT "Restaurant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dish" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "FoodKind" NOT NULL,
    "jainFriendly" BOOLEAN NOT NULL,
    "spiceLevel" INTEGER NOT NULL,
    "allergens" "Allergen"[] NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    "prepMinutes" INTEGER NOT NULL,
    "rating" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "Dish_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cart" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "restaurantId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Cart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CartItem" (
    "cartId" UUID NOT NULL,
    "dishId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "CartItem_pkey" PRIMARY KEY ("cartId","dishId")
);

-- CreateTable
CREATE TABLE "OrderPreview" (
    "id" UUID NOT NULL,
    "confirmationTokenHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "cartId" UUID NOT NULL,
    "cartVersion" INTEGER NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "deliveryCity" TEXT NOT NULL,
    "deliveryAddress" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "confirmationsNeeded" INTEGER NOT NULL,
    "confirmationsCompleted" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderPreview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "previewId" UUID NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "deliveryCity" TEXT NOT NULL,
    "deliveryAddress" TEXT NOT NULL,
    "etaMinutes" INTEGER NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PLACED',
    "placedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMPTZ(3),
    "preparingAt" TIMESTAMPTZ(3),
    "outForDeliveryAt" TIMESTAMPTZ(3),
    "deliveredAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "orderId" UUID NOT NULL,
    "dishId" TEXT NOT NULL,
    "dishName" TEXT NOT NULL,
    "unitPricePaise" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("orderId","dishId")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "AccessToken_tokenHash_key" ON "AccessToken"("tokenHash");

-- CreateIndex
CREATE INDEX "AccessToken_userId_idx" ON "AccessToken"("userId");

-- CreateIndex
CREATE INDEX "Restaurant_city_open_cuisine_idx" ON "Restaurant"("city", "open", "cuisine");

-- CreateIndex
CREATE INDEX "Dish_restaurantId_kind_spiceLevel_idx" ON "Dish"("restaurantId", "kind", "spiceLevel");

-- CreateIndex
CREATE UNIQUE INDEX "Cart_userId_key" ON "Cart"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Cart_id_userId_key" ON "Cart"("id", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderPreview_confirmationTokenHash_key" ON "OrderPreview"("confirmationTokenHash");

-- CreateIndex
CREATE INDEX "OrderPreview_cartId_cartVersion_idx" ON "OrderPreview"("cartId", "cartVersion");

-- CreateIndex
CREATE INDEX "OrderPreview_userId_expiresAt_idx" ON "OrderPreview"("userId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrderPreview_id_userId_key" ON "OrderPreview"("id", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_previewId_key" ON "Order"("previewId");

-- CreateIndex
CREATE INDEX "Order_userId_placedAt_idx" ON "Order"("userId", "placedAt");

-- CreateIndex
CREATE INDEX "Order_restaurantId_status_idx" ON "Order"("restaurantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Order_previewId_userId_key" ON "Order"("previewId", "userId");

-- AddForeignKey
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AccessToken" ADD CONSTRAINT "AccessToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Dish" ADD CONSTRAINT "Dish_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OrderPreview" ADD CONSTRAINT "OrderPreview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OrderPreview" ADD CONSTRAINT "OrderPreview_cartId_userId_fkey" FOREIGN KEY ("cartId", "userId") REFERENCES "Cart"("id", "userId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_previewId_userId_fkey" FOREIGN KEY ("previewId", "userId") REFERENCES "OrderPreview"("id", "userId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Hand-written PostgreSQL checks. An empty array declares no allergens.
-- The two NOT NULL array columns above also reject missing allergen data.
ALTER TABLE "Profile"
    ADD CONSTRAINT "Profile_budget" CHECK ("budgetPaise" >= 0),
    ADD CONSTRAINT "Profile_allergens" CHECK (array_position("allergens", NULL) IS NULL),
    ADD CONSTRAINT "Profile_coordinates" CHECK (
        ("lat" IS NULL AND "lng" IS NULL) OR
        ("lat" IS NOT NULL AND "lng" IS NOT NULL AND
         "lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180)
    );

ALTER TABLE "AccessToken"
    ADD CONSTRAINT "AccessToken_expiry" CHECK ("expiresAt" > "createdAt"),
    ADD CONSTRAINT "AccessToken_revocation" CHECK ("revokedAt" IS NULL OR "revokedAt" >= "createdAt");

ALTER TABLE "Restaurant"
    ADD CONSTRAINT "Restaurant_coordinates" CHECK ("lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180),
    ADD CONSTRAINT "Restaurant_rating" CHECK ("rating" BETWEEN 0 AND 5),
    ADD CONSTRAINT "Restaurant_priceBand" CHECK ("priceBand" BETWEEN 1 AND 4);

ALTER TABLE "Dish"
    ADD CONSTRAINT "Dish_price" CHECK ("pricePaise" > 0),
    ADD CONSTRAINT "Dish_prep" CHECK ("prepMinutes" >= 0),
    ADD CONSTRAINT "Dish_spice" CHECK ("spiceLevel" BETWEEN 0 AND 5),
    ADD CONSTRAINT "Dish_rating" CHECK ("rating" BETWEEN 0 AND 5),
    ADD CONSTRAINT "Dish_jain" CHECK (NOT "jainFriendly" OR "kind" = 'veg'),
    ADD CONSTRAINT "Dish_allergens" CHECK (array_position("allergens", NULL) IS NULL);

ALTER TABLE "Cart" ADD CONSTRAINT "Cart_version" CHECK ("version" >= 0);
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_quantity" CHECK ("quantity" > 0);

ALTER TABLE "OrderPreview"
    ADD CONSTRAINT "OrderPreview_version" CHECK ("cartVersion" >= 0),
    ADD CONSTRAINT "OrderPreview_total" CHECK ("totalPaise" > 0),
    ADD CONSTRAINT "OrderPreview_coordinates" CHECK ("lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180),
    ADD CONSTRAINT "OrderPreview_destination" CHECK (btrim("deliveryCity") <> '' AND btrim("deliveryAddress") <> ''),
    ADD CONSTRAINT "OrderPreview_required" CHECK (
        "confirmationsNeeded" = CASE WHEN "totalPaise" > 200000 THEN 2 ELSE 1 END
    ),
    ADD CONSTRAINT "OrderPreview_progress" CHECK ("confirmationsCompleted" BETWEEN 0 AND "confirmationsNeeded"),
    ADD CONSTRAINT "OrderPreview_expiry" CHECK ("expiresAt" > "createdAt"),
    ADD CONSTRAINT "OrderPreview_consumption" CHECK (
        "consumedAt" IS NULL OR
        ("confirmationsCompleted" = "confirmationsNeeded" AND
         "consumedAt" >= "createdAt" AND "consumedAt" < "expiresAt")
    );

ALTER TABLE "Order"
    ADD CONSTRAINT "Order_total" CHECK ("totalPaise" > 0),
    ADD CONSTRAINT "Order_eta" CHECK ("etaMinutes" >= 0),
    ADD CONSTRAINT "Order_destination" CHECK (btrim("deliveryCity") <> '' AND btrim("deliveryAddress") <> ''),
    ADD CONSTRAINT "Order_cancellation" CHECK (
        ("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL) AND
        ("cancelledAt" IS NULL OR "cancelledAt" >= "placedAt")
    ),
    ADD CONSTRAINT "Order_delivery" CHECK (
        ("status" = 'DELIVERED') = ("deliveredAt" IS NOT NULL) AND
        ("deliveredAt" IS NULL OR "deliveredAt" >= "placedAt")
    );

ALTER TABLE "OrderItem"
    ADD CONSTRAINT "OrderItem_price" CHECK ("unitPricePaise" > 0),
    ADD CONSTRAINT "OrderItem_quantity" CHECK ("quantity" > 0);
