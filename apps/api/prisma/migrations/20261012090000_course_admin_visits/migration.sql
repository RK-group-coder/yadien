-- CreateEnum
CREATE TYPE "visit_source" AS ENUM ('COUNTER', 'CLASS');

-- AlterTable
ALTER TABLE "course" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "default_min_size" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "description" TEXT;

-- CreateTable
CREATE TABLE "visit" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "entered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "exited_at" TIMESTAMPTZ(3),
    "source" "visit_source" NOT NULL,
    "staff_id" UUID,

    CONSTRAINT "visit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "visit_tenant_id_branch_id_entered_at_idx" ON "visit"("tenant_id", "branch_id", "entered_at");

-- CreateIndex
CREATE INDEX "visit_tenant_id_member_id_idx" ON "visit"("tenant_id", "member_id");

-- AddForeignKey
ALTER TABLE "visit" ADD CONSTRAINT "visit_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit" ADD CONSTRAINT "visit_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integrity constraints Prisma cannot express.
-- One open visit per member (a member is inside at most one branch at a time). Stale open visits are
-- closed by the app (entered_at + max stay) before a new check-in.
CREATE UNIQUE INDEX visit_one_open_per_member ON "visit" ("tenant_id", "member_id") WHERE "exited_at" IS NULL;
ALTER TABLE "visit" ADD CONSTRAINT visit_exit_after_entry CHECK (exited_at IS NULL OR exited_at >= entered_at);
ALTER TABLE "course"
  ADD CONSTRAINT course_default_minutes_range CHECK (default_minutes BETWEEN 5 AND 600),
  ADD CONSTRAINT course_default_capacity_positive CHECK (default_capacity IS NULL OR default_capacity >= 1),
  ADD CONSTRAINT course_default_min_size_positive CHECK (default_min_size >= 1);
