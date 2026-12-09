-- CreateEnum
CREATE TYPE "InstallmentPlanStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ClickTransactionState" AS ENUM ('PREPARED', 'COMPLETED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'PAYMENT_DUE_SOON';
ALTER TYPE "NotificationType" ADD VALUE 'PAYMENT_OVERDUE';

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "installment_months" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "due_date" TIMESTAMP(3),
ADD COLUMN     "due_reminded_at" TIMESTAMP(3),
ADD COLUMN     "installment_number" INTEGER,
ADD COLUMN     "overdue_notified_at" TIMESTAMP(3),
ADD COLUMN     "plan_id" UUID;

-- CreateTable
CREATE TABLE "installment_plans" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "months" INTEGER NOT NULL,
    "total_amount" DECIMAL(12,2) NOT NULL,
    "status" "InstallmentPlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "completed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "installment_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "click_transactions" (
    "id" SERIAL NOT NULL,
    "click_trans_id" BIGINT NOT NULL,
    "click_paydoc_id" BIGINT NOT NULL,
    "order_id" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "state" "ClickTransactionState" NOT NULL DEFAULT 'PREPARED',
    "error" INTEGER,
    "sign_time" TEXT NOT NULL,
    "completed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "click_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "installment_plans_user_id_course_id_status_idx" ON "installment_plans"("user_id", "course_id", "status");

-- CreateIndex
CREATE INDEX "installment_plans_status_idx" ON "installment_plans"("status");

-- CreateIndex
CREATE UNIQUE INDEX "click_transactions_click_trans_id_key" ON "click_transactions"("click_trans_id");

-- CreateIndex
CREATE INDEX "click_transactions_order_id_state_idx" ON "click_transactions"("order_id", "state");

-- CreateIndex
CREATE INDEX "click_transactions_created_at_idx" ON "click_transactions"("created_at");

-- CreateIndex
CREATE INDEX "orders_status_due_date_idx" ON "orders"("status", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "orders_plan_id_installment_number_key" ON "orders"("plan_id", "installment_number");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "installment_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "click_transactions" ADD CONSTRAINT "click_transactions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

