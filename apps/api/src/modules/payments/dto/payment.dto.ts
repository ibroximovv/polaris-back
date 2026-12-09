import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  type AdminInstallmentPlan,
  type AdminOrder,
  type AdminOrderCheckout,
  CLICK_TRANSACTION_STATES,
  type ClickTransactionRecord,
  type ClickTransactionState,
  type CourseAccess,
  type CourseAccessReason,
  INSTALLMENT_PLAN_STATUSES,
  type InstallmentOption,
  type InstallmentPlan,
  type InstallmentPlanStatus,
  ORDER_STATUSES,
  type Order,
  type OrderStatus,
  PAYMENT_PROVIDERS,
  PAYME_TRANSACTION_STATES,
  type PaymentCheckout,
  type PaymentProvider,
  type PaymeLang,
  type PaymeOrderAccount,
  type PaymeTransactionRecord,
  type PaymeTransactionState,
} from '@nestjs-template/types';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { toBoolean } from '../../users/dto/user-query.dto';
import { MAX_INSTALLMENT_MONTHS } from '../installments.utils';

const PAYME_LANGS: PaymeLang[] = ['uz', 'ru', 'en'];
const ACCESS_REASONS: CourseAccessReason[] = ['free', 'paid', 'staff', 'not_paid', 'overdue'];

export class PayOrderDto {
  @ApiPropertyOptional({ enum: PAYMENT_PROVIDERS, default: 'payme', description: 'Payment system' })
  @IsOptional()
  @IsIn(PAYMENT_PROVIDERS)
  provider?: PaymentProvider;

  @ApiPropertyOptional({ enum: PAYME_LANGS, default: 'uz', description: 'Language of the Payme checkout page' })
  @IsOptional()
  @IsIn(PAYME_LANGS)
  lang?: PaymeLang;
}

export class CheckoutDto extends PayOrderDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  course_id!: string;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: MAX_INSTALLMENT_MONTHS,
    default: 1,
    description: "1 (or omitted) = full payment; otherwise one of the course's installment_months",
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_INSTALLMENT_MONTHS)
  months?: number;
}

export class AdminCreateOrderDto {
  @ApiProperty({ format: 'uuid', description: 'Course to pay for; may be unpublished, price must be > 0' })
  @IsUUID()
  course_id!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Buyer; defaults to the admin making the request' })
  @IsOptional()
  @IsUUID()
  user_id?: string;

  @ApiPropertyOptional({ enum: PAYME_LANGS, default: 'uz', description: 'Language of the Payme checkout page' })
  @IsOptional()
  @IsIn(PAYME_LANGS)
  lang?: PaymeLang;
}

export class OrderQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ORDER_STATUSES })
  @IsOptional()
  @IsIn(ORDER_STATUSES)
  status?: OrderStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  course_id?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  user_id?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Months of one installment plan' })
  @IsOptional()
  @IsUUID()
  plan_id?: string;

  @ApiPropertyOptional({ type: Boolean, description: 'true = unpaid installments past their due date (debts)' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  overdue?: boolean;
}

export class InstallmentPlanQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: INSTALLMENT_PLAN_STATUSES })
  @IsOptional()
  @IsIn(INSTALLMENT_PLAN_STATUSES)
  status?: InstallmentPlanStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  course_id?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  user_id?: string;

  @ApiPropertyOptional({ type: Boolean, description: 'true = debtors: active plans with an overdue month' })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  overdue?: boolean;
}

export class ClickTransactionQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: CLICK_TRANSACTION_STATES })
  @IsOptional()
  @IsIn(CLICK_TRANSACTION_STATES)
  state?: ClickTransactionState;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  order_id?: string;
}

export class PaymeTransactionQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PAYME_TRANSACTION_STATES })
  @IsOptional()
  @IsIn(PAYME_TRANSACTION_STATES)
  state?: PaymeTransactionState;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  order_id?: string;
}

class OrderCourseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
}

class OrderUserDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() full_name!: string;
  @ApiProperty() phone!: string;
}

export class OrderDto implements Order {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: OrderCourseDto }) course!: OrderCourseDto;
  @ApiProperty({ description: "UZS (so'm)" }) amount!: number;
  @ApiProperty({ enum: ORDER_STATUSES }) status!: OrderStatus;
  @ApiPropertyOptional({ type: String, nullable: true, example: 'payme' }) provider!: string | null;
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true }) plan_id!: string | null;
  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Month number in the plan' })
  installment_number!: number | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) due_date!: string | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) paid_at!: string | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) cancelled_at!: string | null;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
}

export class AdminOrderDto extends OrderDto implements AdminOrder {
  @ApiProperty({ type: OrderUserDto }) user!: OrderUserDto;
}

export class InstallmentOptionDto implements InstallmentOption {
  @ApiProperty() months!: number;
  @ApiProperty({ description: "First payment, UZS (so'm)" }) first_amount!: number;
  @ApiProperty({ description: "Every next month, UZS (so'm)" }) monthly_amount!: number;
  @ApiProperty({ description: "UZS (so'm)" }) total!: number;
}

export class InstallmentPlanDto implements InstallmentPlan {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: OrderCourseDto }) course!: OrderCourseDto;
  @ApiProperty() months!: number;
  @ApiProperty({ description: "UZS (so'm)" }) total_amount!: number;
  @ApiProperty({ description: "UZS (so'm)" }) paid_amount!: number;
  @ApiProperty({ enum: INSTALLMENT_PLAN_STATUSES }) status!: InstallmentPlanStatus;
  @ApiProperty({ type: [OrderDto], description: 'Months in order' }) installments!: OrderDto[];
  @ApiPropertyOptional({ type: OrderDto, nullable: true, description: 'The month to pay next' })
  next_installment!: OrderDto | null;
  @ApiProperty() is_overdue!: boolean;
  @ApiProperty({ description: 'Access is closed because of the debt' }) access_locked!: boolean;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) completed_at!: string | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) cancelled_at!: string | null;
}

export class AdminInstallmentPlanDto extends InstallmentPlanDto implements AdminInstallmentPlan {
  @ApiProperty({ type: OrderUserDto }) user!: OrderUserDto;
}

export class PaymentCheckoutDto implements PaymentCheckout {
  @ApiProperty({ type: OrderDto, description: 'The order paid by this link' }) order!: OrderDto;
  @ApiProperty({ enum: PAYMENT_PROVIDERS }) provider!: PaymentProvider;
  @ApiProperty({ description: 'Payment page; redirect the student here' }) checkout_url!: string;
  @ApiPropertyOptional({ type: InstallmentPlanDto, nullable: true }) plan!: InstallmentPlanDto | null;
}

export class CourseAccessDto implements CourseAccess {
  @ApiProperty({ format: 'uuid' }) course_id!: string;
  @ApiProperty({ description: "UZS (so'm); 0 = free" }) price!: number;
  @ApiProperty() has_access!: boolean;
  @ApiProperty({ enum: ACCESS_REASONS }) reason!: CourseAccessReason;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) enrolled_at!: string | null;
  @ApiPropertyOptional({ type: OrderDto, nullable: true }) pending_order!: OrderDto | null;
  @ApiPropertyOptional({ type: InstallmentPlanDto, nullable: true }) plan!: InstallmentPlanDto | null;
  @ApiProperty({ type: [InstallmentOptionDto] }) installment_options!: InstallmentOptionDto[];
}

export class ClickTransactionDto implements ClickTransactionRecord {
  @ApiProperty({ description: 'merchant_prepare_id' }) id!: number;
  @ApiProperty() click_trans_id!: string;
  @ApiProperty() click_paydoc_id!: string;
  @ApiProperty({ format: 'uuid' }) order_id!: string;
  @ApiProperty({ description: "UZS (so'm)" }) amount!: number;
  @ApiProperty({ enum: CLICK_TRANSACTION_STATES }) state!: ClickTransactionState;
  @ApiPropertyOptional({ type: Number, nullable: true }) error!: number | null;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) completed_at!: string | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) cancelled_at!: string | null;
}

export class PaymeTransactionDto implements PaymeTransactionRecord {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() transaction_id!: string;
  @ApiProperty({ format: 'uuid' }) order_id!: string;
  @ApiProperty({ description: "UZS (so'm)" }) amount!: number;
  @ApiProperty({ enum: PAYME_TRANSACTION_STATES }) state!: PaymeTransactionState;
  @ApiProperty({ format: 'date-time' }) create_time!: string;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) perform_time!: string | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) cancel_time!: string | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) reason!: number | null;
}

class PaymeOrderAccountDto implements PaymeOrderAccount {
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    example: { order_id: '9a7b1c2d-0000-4000-8000-000000000000' },
    description: 'The account fields to enter in the Payme sandbox',
  })
  account!: Record<string, string>;

  @ApiProperty({ description: "Amount in tiyin (so'm * 100), as Payme sends it", example: 150000000 })
  amount!: number;
}

export class AdminOrderCheckoutDto implements AdminOrderCheckout {
  @ApiProperty({ type: AdminOrderDto }) order!: AdminOrderDto;
  @ApiProperty({ description: 'Payme checkout page for this order' }) checkout_url!: string;
  @ApiProperty({ type: PaymeOrderAccountDto }) payme!: PaymeOrderAccountDto;
}
