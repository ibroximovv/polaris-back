import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  type AdminOrder,
  type CourseAccess,
  ORDER_STATUSES,
  type Order,
  type OrderStatus,
  PAYME_TRANSACTION_STATES,
  type PaymentCheckout,
  type PaymeLang,
  type PaymeTransactionRecord,
  type PaymeTransactionState,
} from '@nestjs-template/types';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const PAYME_LANGS: PaymeLang[] = ['uz', 'ru', 'en'];

export class CheckoutDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  course_id!: string;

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
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) paid_at!: string | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) cancelled_at!: string | null;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
}

export class AdminOrderDto extends OrderDto implements AdminOrder {
  @ApiProperty({ type: OrderUserDto }) user!: OrderUserDto;
}

export class PaymentCheckoutDto implements PaymentCheckout {
  @ApiProperty({ type: OrderDto }) order!: OrderDto;
  @ApiProperty({ description: 'Payme checkout page; redirect the student here' }) checkout_url!: string;
}

export class CourseAccessDto implements CourseAccess {
  @ApiProperty({ format: 'uuid' }) course_id!: string;
  @ApiProperty({ description: "UZS (so'm); 0 = free" }) price!: number;
  @ApiProperty() has_access!: boolean;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) enrolled_at!: string | null;
  @ApiPropertyOptional({ type: OrderDto, nullable: true }) pending_order!: OrderDto | null;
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
