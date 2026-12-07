-- CreateEnum
CREATE TYPE "food_order_status" AS ENUM ('PLACED', 'READY', 'PICKED_UP', 'CANCELLED');

-- CreateTable
CREATE TABLE "menu_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "section" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "image_url" TEXT,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "menu_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_order" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "pickup_at" TIMESTAMPTZ(3) NOT NULL,
    "pickup_code" TEXT NOT NULL,
    "status" "food_order_status" NOT NULL DEFAULT 'PLACED',
    "total" DECIMAL(10,2) NOT NULL,
    "note" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMPTZ(3),
    "picked_up_at" TIMESTAMPTZ(3),

    CONSTRAINT "food_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_order_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "menu_item_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "unit_price" DECIMAL(10,2) NOT NULL,
    "qty" INTEGER NOT NULL,

    CONSTRAINT "food_order_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "menu_item_tenant_id_branch_id_idx" ON "menu_item"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "food_order_tenant_id_member_id_idx" ON "food_order"("tenant_id", "member_id");

-- CreateIndex
CREATE INDEX "food_order_tenant_id_branch_id_pickup_at_idx" ON "food_order"("tenant_id", "branch_id", "pickup_at");

-- CreateIndex
CREATE UNIQUE INDEX "food_order_tenant_id_idempotency_key_key" ON "food_order"("tenant_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "food_order_item_order_id_idx" ON "food_order_item"("order_id");

-- AddForeignKey
ALTER TABLE "menu_item" ADD CONSTRAINT "menu_item_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "food_order" ADD CONSTRAINT "food_order_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "food_order" ADD CONSTRAINT "food_order_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "food_order_item" ADD CONSTRAINT "food_order_item_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "food_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "food_order_item" ADD CONSTRAINT "food_order_item_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "menu_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integrity constraints Prisma cannot express.
ALTER TABLE "menu_item"
  ADD CONSTRAINT menu_item_price_nonneg CHECK (price >= 0);
ALTER TABLE "food_order"
  ADD CONSTRAINT food_order_total_nonneg CHECK (total >= 0),
  ADD CONSTRAINT food_order_pickup_code_format CHECK (pickup_code ~ '^[0-9]{4}$');
ALTER TABLE "food_order_item"
  ADD CONSTRAINT food_order_item_qty_range CHECK (qty BETWEEN 1 AND 20),
  ADD CONSTRAINT food_order_item_unit_price_nonneg CHECK (unit_price >= 0);
