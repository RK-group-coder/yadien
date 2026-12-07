-- Additive only: coach photos uploaded from the coach workspace.
CREATE TABLE "coach_image" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "coach_id" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "mime" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "coach_image_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coach_image_kind_check" CHECK ("kind" IN ('AVATAR', 'PHOTO')),
  CONSTRAINT "coach_image_coach_fkey" FOREIGN KEY ("tenant_id", "coach_id") REFERENCES "coach"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "coach_image_tenant_id_coach_id_kind_key" ON "coach_image"("tenant_id", "coach_id", "kind");
