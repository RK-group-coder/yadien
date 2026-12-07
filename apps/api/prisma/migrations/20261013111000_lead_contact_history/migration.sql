CREATE TABLE "sales_lead_contact" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "lead_id" UUID NOT NULL,
  "staff_id" UUID NOT NULL,
  "staff_name" TEXT NOT NULL,
  "contacted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_lead_contact_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_lead_contact_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "sales_lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "sales_lead_contact_tenant_id_lead_id_contacted_at_idx" ON "sales_lead_contact"("tenant_id", "lead_id", "contacted_at");
