-- AlterTable
ALTER TABLE "course_modules" ADD COLUMN     "image_upload_id" UUID;

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "price" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "course_module_files" (
    "id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "upload_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "course_module_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "course_module_files_upload_id_key" ON "course_module_files"("upload_id");

-- CreateIndex
CREATE INDEX "course_module_files_module_id_position_idx" ON "course_module_files"("module_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "course_modules_image_upload_id_key" ON "course_modules"("image_upload_id");

-- AddForeignKey
ALTER TABLE "course_modules" ADD CONSTRAINT "course_modules_image_upload_id_fkey" FOREIGN KEY ("image_upload_id") REFERENCES "uploads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_module_files" ADD CONSTRAINT "course_module_files_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "course_modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_module_files" ADD CONSTRAINT "course_module_files_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "uploads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

