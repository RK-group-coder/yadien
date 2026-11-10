-- CreateEnum
CREATE TYPE "member_field_type" AS ENUM ('TEXT', 'NUMBER', 'DATE', 'SELECT');

-- CreateEnum
CREATE TYPE "transfer_kind" AS ENUM ('WALLET', 'MEMBERSHIP');

-- CreateEnum
CREATE TYPE "notification_status" AS ENUM ('SCHEDULED', 'SENT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "coupon_kind" AS ENUM ('PERCENT', 'AMOUNT');

-- AlterEnum
ALTER TYPE "wallet_txn_reason" ADD VALUE 'TRANSFER';

-- AlterTable
ALTER TABLE "branch" ADD COLUMN     "address" TEXT,
ADD COLUMN     "intro" TEXT,
ADD COLUMN     "open_hours" TEXT,
ADD COLUMN     "phone" TEXT;

-- AlterTable
ALTER TABLE "member" ADD COLUMN     "custom_fields" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "sale" ADD COLUMN     "coupon_discount" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "coupon_id" UUID;

-- AlterTable
ALTER TABLE "session" ADD COLUMN     "cancel_reason" TEXT;

-- AlterTable
ALTER TABLE "tenant_settings" ADD COLUMN     "prefs" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "member_field_def" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "member_field_type" NOT NULL,
    "options" TEXT[],
    "required" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_field_def_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_transfer" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "kind" "transfer_kind" NOT NULL,
    "from_member_id" UUID NOT NULL,
    "to_member_id" UUID NOT NULL,
    "wallet_id" UUID,
    "new_wallet_id" UUID,
    "membership_id" UUID,
    "credits" INTEGER,
    "note" TEXT,
    "staff_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_rental" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "renter_name" TEXT NOT NULL,
    "renter_phone" TEXT,
    "fee" DECIMAL(10,2),
    "note" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "staff_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_rental_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "channels" TEXT[],
    "audience" JSONB NOT NULL,
    "send_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "notification_status" NOT NULL DEFAULT 'SCHEDULED',
    "sent_at" TIMESTAMPTZ(3),
    "recipient_count" INTEGER NOT NULL DEFAULT 0,
    "staff_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_notification" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "banner" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "image_url" TEXT,
    "link_url" TEXT,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "banner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "coupon_kind" NOT NULL,
    "value" INTEGER NOT NULL,
    "min_spend" INTEGER,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "usage_limit" INTEGER,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "member_field_def_tenant_id_key_key" ON "member_field_def"("tenant_id", "key");

-- CreateIndex
CREATE INDEX "member_transfer_tenant_id_from_member_id_idx" ON "member_transfer"("tenant_id", "from_member_id");

-- CreateIndex
CREATE INDEX "member_transfer_tenant_id_to_member_id_idx" ON "member_transfer"("tenant_id", "to_member_id");

-- CreateIndex
CREATE INDEX "room_rental_tenant_id_branch_id_start_at_idx" ON "room_rental"("tenant_id", "branch_id", "start_at");

-- CreateIndex
CREATE INDEX "room_rental_room_id_start_at_idx" ON "room_rental"("room_id", "start_at");

-- CreateIndex
CREATE INDEX "notification_tenant_id_status_send_at_idx" ON "notification"("tenant_id", "status", "send_at");

-- CreateIndex
CREATE INDEX "member_notification_tenant_id_member_id_idx" ON "member_notification"("tenant_id", "member_id");

-- CreateIndex
CREATE UNIQUE INDEX "member_notification_notification_id_member_id_key" ON "member_notification"("notification_id", "member_id");

-- CreateIndex
CREATE INDEX "banner_tenant_id_idx" ON "banner"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_tenant_id_code_key" ON "coupon"("tenant_id", "code");

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupon"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_rental" ADD CONSTRAINT "room_rental_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_rental" ADD CONSTRAINT "room_rental_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_notification" ADD CONSTRAINT "member_notification_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integrity constraints Prisma cannot express.
ALTER TABLE "room_rental" ADD CONSTRAINT room_rental_range CHECK (end_at > start_at);
ALTER TABLE "coupon" ADD CONSTRAINT coupon_value CHECK ((kind = 'PERCENT' AND value BETWEEN 1 AND 100) OR (kind = 'AMOUNT' AND value >= 1));
ALTER TABLE "coupon" ADD CONSTRAINT coupon_usage CHECK (used_count >= 0 AND (usage_limit IS NULL OR used_count <= usage_limit));
ALTER TABLE "sale" ADD CONSTRAINT sale_coupon_discount CHECK (coupon_discount >= 0 AND coupon_discount <= discount);
