-- CreateEnum
CREATE TYPE "SalesLeadStatus" AS ENUM ('UNBOOKED', 'UNVISITED', 'FOLLOWING', 'CONVERTED');

-- CreateEnum
CREATE TYPE "SalesToStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'USED');

-- CreateTable
CREATE TABLE "sales_lead" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "status" "SalesLeadStatus" NOT NULL DEFAULT 'UNBOOKED',
    "follow_up_at" TIMESTAMPTZ(3),
    "member_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_lead_visit" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "visited_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_lead_visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_attachment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_to_request" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "requester_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "plan_name" TEXT NOT NULL,
    "list_price" DECIMAL(10,2) NOT NULL,
    "offer_price" DECIMAL(10,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "SalesToStatus" NOT NULL DEFAULT 'PENDING',
    "reply" TEXT,
    "reviewer_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_to_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_agreement" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "plan_name" TEXT NOT NULL,
    "contract_version_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "terms" TEXT NOT NULL,
    "list_price" DECIMAL(10,2) NOT NULL,
    "agreed_price" DECIMAL(10,2) NOT NULL,
    "signer_name" TEXT NOT NULL,
    "signature" JSONB NOT NULL,
    "signed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "to_request_id" UUID,

    CONSTRAINT "sales_agreement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sales_lead_tenant_id_branch_id_owner_id_status_idx" ON "sales_lead"("tenant_id", "branch_id", "owner_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sales_lead_tenant_id_branch_id_phone_key" ON "sales_lead"("tenant_id", "branch_id", "phone");

-- CreateIndex
CREATE INDEX "sales_lead_visit_tenant_id_lead_id_idx" ON "sales_lead_visit"("tenant_id", "lead_id");

-- CreateIndex
CREATE INDEX "sales_attachment_tenant_id_lead_id_idx" ON "sales_attachment"("tenant_id", "lead_id");

-- CreateIndex
CREATE INDEX "sales_to_request_tenant_id_branch_id_status_idx" ON "sales_to_request"("tenant_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sales_agreement_lead_id_key" ON "sales_agreement"("lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_agreement_to_request_id_key" ON "sales_agreement"("to_request_id");

-- CreateIndex
CREATE INDEX "sales_agreement_tenant_id_branch_id_signed_at_idx" ON "sales_agreement"("tenant_id", "branch_id", "signed_at");

-- AddForeignKey
ALTER TABLE "sales_lead_visit" ADD CONSTRAINT "sales_lead_visit_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "sales_lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_attachment" ADD CONSTRAINT "sales_attachment_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "sales_lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_to_request" ADD CONSTRAINT "sales_to_request_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "sales_lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_agreement" ADD CONSTRAINT "sales_agreement_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "sales_lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_agreement" ADD CONSTRAINT "sales_agreement_to_request_id_fkey" FOREIGN KEY ("to_request_id") REFERENCES "sales_to_request"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
