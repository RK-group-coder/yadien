-- CreateEnum
CREATE TYPE "coach_type" AS ENUM ('STAFF', 'FREELANCE');

-- CreateEnum
CREATE TYPE "room_tier" AS ENUM ('OPEN', 'VIP');

-- CreateEnum
CREATE TYPE "course_type" AS ENUM ('GROUP', 'PRIVATE');

-- CreateEnum
CREATE TYPE "session_status" AS ENUM ('NORMAL', 'CANCELLED');

-- CreateEnum
CREATE TYPE "member_status" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "membership_status" AS ENUM ('ACTIVE', 'PAUSED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "billing_mode" AS ENUM ('RECURRING', 'MANUAL');

-- CreateEnum
CREATE TYPE "payment_source" AS ENUM ('WALLET', 'MEMBERSHIP');

-- CreateEnum
CREATE TYPE "booking_status" AS ENUM ('BOOKED', 'CANCELLED', 'REDEEMED');

-- CreateEnum
CREATE TYPE "wallet_txn_reason" AS ENUM ('PURCHASE', 'BOOK', 'REFUND', 'ADJUST');

-- CreateTable
CREATE TABLE "tenant_group" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant" (
    "id" UUID NOT NULL,
    "group_id" UUID,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_settings" (
    "tenant_id" UUID NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Taipei',
    "booking_open_days" INTEGER NOT NULL DEFAULT 7,
    "publish_days" INTEGER NOT NULL DEFAULT 30,
    "cancel_deadline_hours" INTEGER NOT NULL DEFAULT 12,

    CONSTRAINT "tenant_settings_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "branch" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch_settings" (
    "branch_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "booking_open_days" INTEGER,
    "publish_days" INTEGER,
    "cancel_deadline_hours" INTEGER,

    CONSTRAINT "branch_settings_pkey" PRIMARY KEY ("branch_id")
);

-- CreateTable
CREATE TABLE "role" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "permissions" TEXT[],

    CONSTRAINT "role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_branch" (
    "tenant_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,

    CONSTRAINT "staff_branch_pkey" PRIMARY KEY ("staff_id","branch_id")
);

-- CreateTable
CREATE TABLE "coach" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "staff_id" UUID,
    "name" TEXT NOT NULL,
    "type" "coach_type" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "coach_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coach_branch" (
    "tenant_id" UUID NOT NULL,
    "coach_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,

    CONSTRAINT "coach_branch_pkey" PRIMARY KEY ("coach_id","branch_id")
);

-- CreateTable
CREATE TABLE "coach_course_category" (
    "tenant_id" UUID NOT NULL,
    "coach_id" UUID NOT NULL,
    "course_category_id" UUID NOT NULL,

    CONSTRAINT "coach_course_category_pkey" PRIMARY KEY ("coach_id","course_category_id")
);

-- CreateTable
CREATE TABLE "coach_shift" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "coach_id" UUID NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "coach_shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "tier" "room_tier" NOT NULL DEFAULT 'OPEN',
    "capacity" INTEGER NOT NULL,

    CONSTRAINT "room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_category" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "course_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "course_category_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "course_type" NOT NULL,
    "default_minutes" INTEGER NOT NULL DEFAULT 60,
    "default_capacity" INTEGER,

    CONSTRAINT "course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_price" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "room_tier" "room_tier" NOT NULL,
    "price" DECIMAL(10,2),

    CONSTRAINT "course_price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "coach_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "minutes" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL,
    "booked_count" INTEGER NOT NULL DEFAULT 0,
    "min_size" INTEGER NOT NULL DEFAULT 1,
    "status" "session_status" NOT NULL DEFAULT 'NORMAL',
    "series_id" UUID,
    "publish_at" TIMESTAMPTZ(3) NOT NULL,
    "booking_open_at" TIMESTAMPTZ(3) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "member_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_type" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "course_category_id" UUID,
    "name" TEXT NOT NULL,

    CONSTRAINT "ticket_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_plan" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "ticket_type_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "credits" INTEGER NOT NULL,
    "price" DECIMAL(10,2),
    "valid_days" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ticket_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_wallet" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "ticket_type_id" UUID NOT NULL,
    "ticket_plan_id" UUID,
    "balance" INTEGER NOT NULL,
    "unit_value" DECIMAL(10,2),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_transaction" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "wallet_id" UUID NOT NULL,
    "booking_id" UUID,
    "delta" INTEGER NOT NULL,
    "reason" "wallet_txn_reason" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pass_plan" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "monthly_price" DECIMAL(10,2),
    "contract_months" INTEGER,
    "billing_mode" "billing_mode" NOT NULL DEFAULT 'RECURRING',
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "pass_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_entitlement" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "pass_plan_id" UUID NOT NULL,
    "course_category_id" UUID NOT NULL,
    "per_month" INTEGER,

    CONSTRAINT "plan_entitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_addon" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "pass_plan_id" UUID NOT NULL,
    "course_category_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "monthly_price" DECIMAL(10,2),
    "per_month" INTEGER,

    CONSTRAINT "plan_addon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "pass_plan_id" UUID NOT NULL,
    "contract_start" DATE NOT NULL,
    "contract_end" DATE,
    "status" "membership_status" NOT NULL DEFAULT 'ACTIVE',
    "billing_mode" "billing_mode" NOT NULL,
    "paid_through" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_addon" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "plan_addon_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,

    CONSTRAINT "membership_addon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_usage" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "course_category_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "quota" INTEGER NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "membership_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "payment_source" "payment_source" NOT NULL,
    "wallet_id" UUID,
    "membership_id" UUID,
    "membership_usage_id" UUID,
    "status" "booking_status" NOT NULL DEFAULT 'BOOKED',
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,

    CONSTRAINT "booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "redemption" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "staff_id" UUID,
    "amount" DECIMAL(10,2),
    "redeemed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "redemption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenant_slug_key" ON "tenant"("slug");

-- CreateIndex
CREATE INDEX "branch_tenant_id_idx" ON "branch"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "branch_tenant_id_id_key" ON "branch"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "branch_settings_tenant_id_branch_id_key" ON "branch_settings"("tenant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_tenant_id_name_key" ON "role"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "staff_tenant_id_email_key" ON "staff"("tenant_id", "email");

-- CreateIndex
CREATE INDEX "staff_branch_tenant_id_idx" ON "staff_branch"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "coach_staff_id_key" ON "coach"("staff_id");

-- CreateIndex
CREATE INDEX "coach_tenant_id_idx" ON "coach"("tenant_id");

-- CreateIndex
CREATE INDEX "coach_branch_tenant_id_idx" ON "coach_branch"("tenant_id");

-- CreateIndex
CREATE INDEX "coach_course_category_tenant_id_idx" ON "coach_course_category"("tenant_id");

-- CreateIndex
CREATE INDEX "coach_shift_tenant_id_branch_id_start_at_idx" ON "coach_shift"("tenant_id", "branch_id", "start_at");

-- CreateIndex
CREATE INDEX "coach_shift_coach_id_start_at_idx" ON "coach_shift"("coach_id", "start_at");

-- CreateIndex
CREATE INDEX "room_tenant_id_branch_id_idx" ON "room"("tenant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_category_tenant_id_code_key" ON "course_category"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "course_tenant_id_idx" ON "course"("tenant_id");

-- CreateIndex
CREATE INDEX "course_price_tenant_id_idx" ON "course_price"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_price_course_id_room_tier_key" ON "course_price"("course_id", "room_tier");

-- CreateIndex
CREATE INDEX "session_tenant_id_branch_id_start_at_idx" ON "session"("tenant_id", "branch_id", "start_at");

-- CreateIndex
CREATE INDEX "session_coach_id_start_at_idx" ON "session"("coach_id", "start_at");

-- CreateIndex
CREATE UNIQUE INDEX "member_tenant_id_phone_key" ON "member"("tenant_id", "phone");

-- CreateIndex
CREATE INDEX "ticket_type_tenant_id_idx" ON "ticket_type"("tenant_id");

-- CreateIndex
CREATE INDEX "ticket_plan_tenant_id_idx" ON "ticket_plan"("tenant_id");

-- CreateIndex
CREATE INDEX "member_wallet_tenant_id_member_id_idx" ON "member_wallet"("tenant_id", "member_id");

-- CreateIndex
CREATE INDEX "wallet_transaction_tenant_id_wallet_id_idx" ON "wallet_transaction"("tenant_id", "wallet_id");

-- CreateIndex
CREATE UNIQUE INDEX "pass_plan_tenant_id_code_key" ON "pass_plan"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "plan_entitlement_tenant_id_idx" ON "plan_entitlement"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "plan_entitlement_pass_plan_id_course_category_id_key" ON "plan_entitlement"("pass_plan_id", "course_category_id");

-- CreateIndex
CREATE INDEX "plan_addon_tenant_id_idx" ON "plan_addon"("tenant_id");

-- CreateIndex
CREATE INDEX "membership_tenant_id_member_id_idx" ON "membership"("tenant_id", "member_id");

-- CreateIndex
CREATE INDEX "membership_addon_tenant_id_membership_id_idx" ON "membership_addon"("tenant_id", "membership_id");

-- CreateIndex
CREATE INDEX "membership_usage_tenant_id_idx" ON "membership_usage"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_usage_membership_id_course_category_id_period_so_key" ON "membership_usage"("membership_id", "course_category_id", "period", "source_key");

-- CreateIndex
CREATE INDEX "booking_tenant_id_member_id_idx" ON "booking"("tenant_id", "member_id");

-- CreateIndex
CREATE INDEX "booking_session_id_idx" ON "booking"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "booking_tenant_id_idempotency_key_key" ON "booking"("tenant_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "redemption_booking_id_key" ON "redemption"("booking_id");

-- CreateIndex
CREATE INDEX "redemption_tenant_id_branch_id_redeemed_at_idx" ON "redemption"("tenant_id", "branch_id", "redeemed_at");

-- AddForeignKey
ALTER TABLE "tenant" ADD CONSTRAINT "tenant_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "tenant_group"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tenant_settings" ADD CONSTRAINT "tenant_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch" ADD CONSTRAINT "branch_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_settings" ADD CONSTRAINT "branch_settings_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role" ADD CONSTRAINT "role_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff" ADD CONSTRAINT "staff_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff" ADD CONSTRAINT "staff_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_branch" ADD CONSTRAINT "staff_branch_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_branch" ADD CONSTRAINT "staff_branch_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach" ADD CONSTRAINT "coach_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach" ADD CONSTRAINT "coach_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_branch" ADD CONSTRAINT "coach_branch_coach_id_fkey" FOREIGN KEY ("coach_id") REFERENCES "coach"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_branch" ADD CONSTRAINT "coach_branch_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_category" ADD CONSTRAINT "coach_course_category_coach_id_fkey" FOREIGN KEY ("coach_id") REFERENCES "coach"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_course_category" ADD CONSTRAINT "coach_course_category_course_category_id_fkey" FOREIGN KEY ("course_category_id") REFERENCES "course_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_shift" ADD CONSTRAINT "coach_shift_coach_id_fkey" FOREIGN KEY ("coach_id") REFERENCES "coach"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_shift" ADD CONSTRAINT "coach_shift_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room" ADD CONSTRAINT "room_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_category" ADD CONSTRAINT "course_category_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course" ADD CONSTRAINT "course_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course" ADD CONSTRAINT "course_course_category_id_fkey" FOREIGN KEY ("course_category_id") REFERENCES "course_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_price" ADD CONSTRAINT "course_price_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_coach_id_fkey" FOREIGN KEY ("coach_id") REFERENCES "coach"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member" ADD CONSTRAINT "member_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_type" ADD CONSTRAINT "ticket_type_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_type" ADD CONSTRAINT "ticket_type_course_category_id_fkey" FOREIGN KEY ("course_category_id") REFERENCES "course_category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_plan" ADD CONSTRAINT "ticket_plan_ticket_type_id_fkey" FOREIGN KEY ("ticket_type_id") REFERENCES "ticket_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_wallet" ADD CONSTRAINT "member_wallet_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_wallet" ADD CONSTRAINT "member_wallet_ticket_type_id_fkey" FOREIGN KEY ("ticket_type_id") REFERENCES "ticket_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_wallet" ADD CONSTRAINT "member_wallet_ticket_plan_id_fkey" FOREIGN KEY ("ticket_plan_id") REFERENCES "ticket_plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transaction" ADD CONSTRAINT "wallet_transaction_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "member_wallet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transaction" ADD CONSTRAINT "wallet_transaction_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pass_plan" ADD CONSTRAINT "pass_plan_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_entitlement" ADD CONSTRAINT "plan_entitlement_pass_plan_id_fkey" FOREIGN KEY ("pass_plan_id") REFERENCES "pass_plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_entitlement" ADD CONSTRAINT "plan_entitlement_course_category_id_fkey" FOREIGN KEY ("course_category_id") REFERENCES "course_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_addon" ADD CONSTRAINT "plan_addon_pass_plan_id_fkey" FOREIGN KEY ("pass_plan_id") REFERENCES "pass_plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_addon" ADD CONSTRAINT "plan_addon_course_category_id_fkey" FOREIGN KEY ("course_category_id") REFERENCES "course_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_pass_plan_id_fkey" FOREIGN KEY ("pass_plan_id") REFERENCES "pass_plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_addon" ADD CONSTRAINT "membership_addon_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "membership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_addon" ADD CONSTRAINT "membership_addon_plan_addon_id_fkey" FOREIGN KEY ("plan_addon_id") REFERENCES "plan_addon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_usage" ADD CONSTRAINT "membership_usage_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "membership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_usage" ADD CONSTRAINT "membership_usage_course_category_id_fkey" FOREIGN KEY ("course_category_id") REFERENCES "course_category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "member_wallet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_membership_usage_id_fkey" FOREIGN KEY ("membership_usage_id") REFERENCES "membership_usage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redemption" ADD CONSTRAINT "redemption_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
