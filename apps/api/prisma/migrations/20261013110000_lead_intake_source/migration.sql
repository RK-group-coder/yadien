CREATE TYPE "SalesLeadSource" AS ENUM ('STORE', 'WI', 'BR', 'OTHER');
ALTER TABLE "sales_lead"
  ADD COLUMN "source" "SalesLeadSource",
  ADD COLUMN "intake" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "contacted_at" TIMESTAMPTZ(3);
CREATE INDEX "sales_lead_tenant_id_branch_id_intake_contacted_at_idx"
  ON "sales_lead"("tenant_id", "branch_id", "intake", "contacted_at");
