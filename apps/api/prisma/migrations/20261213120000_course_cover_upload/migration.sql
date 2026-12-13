-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "cover_upload_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "courses_cover_upload_id_key" ON "courses"("cover_upload_id");

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_cover_upload_id_fkey" FOREIGN KEY ("cover_upload_id") REFERENCES "uploads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
