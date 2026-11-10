-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('CASH', 'CARD', 'TRANSFER', 'OTHER');

-- CreateEnum
CREATE TYPE "sale_item_kind" AS ENUM ('PRODUCT', 'TICKET_PLAN', 'PASS_PLAN');

-- AlterTable
ALTER TABLE "member" ADD COLUMN     "email" TEXT,
ADD COLUMN     "note" TEXT;

-- CreateTable
CREATE TABLE "membership_leave" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "days" INTEGER,
    "reason" TEXT,
    "staff_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_leave_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_category" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "product_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "category_id" UUID,
    "name" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "member_id" UUID,
    "staff_id" UUID NOT NULL,
    "subtotal" DECIMAL(10,2) NOT NULL,
    "discount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(10,2) NOT NULL,
    "payment_method" "payment_method" NOT NULL,
    "note" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "kind" "sale_item_kind" NOT NULL,
    "ref_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "unit_price" DECIMAL(10,2) NOT NULL,
    "qty" INTEGER NOT NULL,
    "wallet_id" UUID,
    "membership_id" UUID,

    CONSTRAINT "sale_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "membership_leave_tenant_id_membership_id_idx" ON "membership_leave"("tenant_id", "membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_category_tenant_id_name_key" ON "product_category"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "product_tenant_id_idx" ON "product"("tenant_id");

-- CreateIndex
CREATE INDEX "sale_tenant_id_branch_id_created_at_idx" ON "sale"("tenant_id", "branch_id", "created_at");

-- CreateIndex
CREATE INDEX "sale_tenant_id_member_id_idx" ON "sale"("tenant_id", "member_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_tenant_id_idempotency_key_key" ON "sale"("tenant_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "sale_item_sale_id_idx" ON "sale_item"("sale_id");

-- AddForeignKey
ALTER TABLE "membership_leave" ADD CONSTRAINT "membership_leave_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "membership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_item" ADD CONSTRAINT "sale_item_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integrity constraints Prisma cannot express.
CREATE UNIQUE INDEX membership_leave_one_open ON "membership_leave" ("tenant_id", "membership_id") WHERE "ended_at" IS NULL;
ALTER TABLE "membership_leave" ADD CONSTRAINT membership_leave_dates CHECK (end_date >= start_date);
ALTER TABLE "sale" ADD CONSTRAINT sale_amounts CHECK (subtotal >= 0 AND discount >= 0 AND total = subtotal - discount AND total >= 0);
ALTER TABLE "sale_item" ADD CONSTRAINT sale_item_qty CHECK (qty >= 1 AND unit_price >= 0);
ALTER TABLE "product" ADD CONSTRAINT product_price CHECK (price >= 0);
