-- AlterTable
ALTER TABLE "membership" ADD COLUMN     "contract_signed_at" TIMESTAMPTZ(3),
ADD COLUMN     "contract_version_id" UUID;

-- CreateTable
CREATE TABLE "contract_version" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "pass_plan_id" UUID,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "published_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_by" UUID NOT NULL,

    CONSTRAINT "contract_version_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contract_version_tenant_id_pass_plan_id_idx" ON "contract_version"("tenant_id", "pass_plan_id");

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_contract_version_id_fkey" FOREIGN KEY ("contract_version_id") REFERENCES "contract_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_version" ADD CONSTRAINT "contract_version_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_version" ADD CONSTRAINT "contract_version_pass_plan_id_fkey" FOREIGN KEY ("pass_plan_id") REFERENCES "pass_plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_version" ADD CONSTRAINT "contract_version_published_by_fkey" FOREIGN KEY ("published_by") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integrity constraints Prisma cannot express.
-- Version numbers are unique per scope: per pass plan, and separately for the general rules (pass_plan_id NULL).
CREATE UNIQUE INDEX contract_version_plan_version_key ON "contract_version" ("tenant_id", "pass_plan_id", "version") WHERE "pass_plan_id" IS NOT NULL;
CREATE UNIQUE INDEX contract_version_general_version_key ON "contract_version" ("tenant_id", "version") WHERE "pass_plan_id" IS NULL;
ALTER TABLE "contract_version"
  ADD CONSTRAINT contract_version_version_positive CHECK (version >= 1),
  ADD CONSTRAINT contract_version_title_length CHECK (char_length(title) BETWEEN 1 AND 80),
  ADD CONSTRAINT contract_version_body_length CHECK (char_length(body) BETWEEN 1 AND 20000);
-- a signing record names both the version and when it was signed, or neither
ALTER TABLE "membership"
  ADD CONSTRAINT membership_contract_signed_pair CHECK ((contract_version_id IS NULL) = (contract_signed_at IS NULL));
