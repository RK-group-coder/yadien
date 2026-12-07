-- AlterTable
ALTER TABLE "session" ADD COLUMN     "original_coach_id" UUID;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_original_coach_id_fkey" FOREIGN KEY ("original_coach_id") REFERENCES "coach"("id") ON DELETE SET NULL ON UPDATE CASCADE;

