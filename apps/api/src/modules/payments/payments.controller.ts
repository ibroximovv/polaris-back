import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type {
  AdminInstallmentPlan,
  AdminOrder,
  AdminOrderCheckout,
  ClickTransactionRecord,
  CourseAccess,
  InstallmentPlan,
  Order,
  PaginatedResponse,
  PaymentCheckout,
  PaymeTransactionRecord,
} from '@nestjs-template/types';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ApiPaginatedResponse } from '../../common/dto/paginated-response.dto';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  AdminCreateOrderDto,
  AdminInstallmentPlanDto,
  AdminOrderCheckoutDto,
  AdminOrderDto,
  CheckoutDto,
  ClickTransactionDto,
  ClickTransactionQueryDto,
  CourseAccessDto,
  InstallmentPlanDto,
  InstallmentPlanQueryDto,
  OrderDto,
  OrderQueryDto,
  PayOrderDto,
  PaymeTransactionDto,
  PaymeTransactionQueryDto,
  PaymentCheckoutDto,
} from './dto/payment.dto';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@ApiBearerAuth(BEARER_AUTH)
@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('checkout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Start paying for a course, in full or in installments: returns the order and the payment link',
    description:
      '`months` > 1 opens an installment plan (one of the course installment_months); the link pays its first ' +
      'month. Reuses the unpaid order / plan when nothing changed. The link only opens the Payme or Click page; ' +
      'the order becomes PAID (and the course opens) when the payment system confirms the payment.',
  })
  @ApiOkResponse({ type: PaymentCheckoutDto })
  @ApiBadRequestResponse({ description: 'Free course, month count not allowed, or the payment system is not configured' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Already paid, or a payment is in progress' })
  checkout(@CurrentUser() user: AuthUser, @Body() dto: CheckoutDto): Promise<PaymentCheckout> {
    return this.paymentsService.checkout(user, dto);
  }

  @Post('orders/:id/pay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Payment link for my unpaid order: the next month of an installment plan, or an unpaid full order',
  })
  @ApiOkResponse({ type: PaymentCheckoutDto })
  @ApiBadRequestResponse({ description: 'Not PENDING, an earlier month is unpaid, or the payment system is not configured' })
  @ApiConflictResponse({ description: 'The course is already paid' })
  @ApiNotFoundResponse()
  payOrder(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PayOrderDto,
  ): Promise<PaymentCheckout> {
    return this.paymentsService.payOrder(user, id, dto);
  }

  @Get('plans/my')
  @ApiOperation({ summary: 'My installment plans: every month, paid and upcoming, next payment date' })
  @ApiOkResponse({ type: [InstallmentPlanDto] })
  listMyPlans(@CurrentUser() user: AuthUser): Promise<InstallmentPlan[]> {
    return this.paymentsService.listMyPlans(user.id);
  }

  @Get('plans')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: installment plans (filters: status, course_id, user_id, overdue = debtors)' })
  @ApiPaginatedResponse(AdminInstallmentPlanDto)
  findPlans(@Query() query: InstallmentPlanQueryDto): Promise<PaginatedResponse<AdminInstallmentPlan>> {
    return this.paymentsService.findPlans(query);
  }

  @Get('plans/:id')
  @ApiOperation({ summary: 'One installment plan (the owner, or staff)' })
  @ApiOkResponse({ type: InstallmentPlanDto })
  @ApiNotFoundResponse()
  getPlan(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InstallmentPlan | AdminInstallmentPlan> {
    return this.paymentsService.getPlan(user, id);
  }

  @Get('courses/:courseId/access')
  @ApiOperation({
    summary: 'Do I have access to the course (free, paid, overdue), my unpaid order or plan, installment options',
  })
  @ApiOkResponse({ type: CourseAccessDto })
  @ApiNotFoundResponse()
  getCourseAccess(
    @CurrentUser() user: AuthUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ): Promise<CourseAccess> {
    return this.paymentsService.getCourseAccess(user, courseId);
  }

  @Get('orders/my')
  @ApiOperation({ summary: 'My orders, newest first' })
  @ApiPaginatedResponse(OrderDto)
  listMine(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto): Promise<PaginatedResponse<Order>> {
    return this.paymentsService.listMine(user.id, query);
  }

  @Get('orders')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Admin: all orders (filters: status, course_id, user_id, plan_id, overdue; search by name/phone)',
  })
  @ApiPaginatedResponse(AdminOrderDto)
  findAll(@Query() query: OrderQueryDto): Promise<PaginatedResponse<AdminOrder>> {
    return this.paymentsService.findAll(query);
  }

  @Post('orders')
  @Roles('ADMIN')
  @ApiOperation({
    summary: 'Admin: create a test order for Payme (sandbox tests, Payme moderation)',
    description:
      'Opens (or reuses) a PENDING order for the course, for the admin or the given user. The course may be ' +
      'unpublished. Returns the `account` object and the amount in tiyin to enter in the Payme sandbox.',
  })
  @ApiOkResponse({ type: AdminOrderCheckoutDto })
  @ApiBadRequestResponse({ description: 'Free course, or online payment is not configured' })
  @ApiNotFoundResponse({ description: 'Course or user not found' })
  @ApiConflictResponse({ description: 'The user already has the course, or a payment is in progress' })
  @HttpCode(HttpStatus.OK)
  createForPayme(@CurrentUser() user: AuthUser, @Body() dto: AdminCreateOrderDto): Promise<AdminOrderCheckout> {
    return this.paymentsService.createForPayme(user, dto);
  }

  @Get('transactions')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: Payme transaction journal (filters: state, order_id; search by Payme id)' })
  @ApiPaginatedResponse(PaymeTransactionDto)
  findTransactions(@Query() query: PaymeTransactionQueryDto): Promise<PaginatedResponse<PaymeTransactionRecord>> {
    return this.paymentsService.findTransactions(query);
  }

  @Get('click-transactions')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: Click transaction journal (filters: state, order_id; search by click_trans_id)' })
  @ApiPaginatedResponse(ClickTransactionDto)
  findClickTransactions(@Query() query: ClickTransactionQueryDto): Promise<PaginatedResponse<ClickTransactionRecord>> {
    return this.paymentsService.findClickTransactions(query);
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'One order (the owner, or staff)' })
  @ApiOkResponse({ type: OrderDto })
  @ApiNotFoundResponse()
  getOne(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<Order | AdminOrder> {
    return this.paymentsService.getOne(user, id);
  }

  @Patch('orders/:id/cancel')
  @ApiOperation({ summary: 'Cancel my unpaid order (an installment: the whole plan, only before its first payment)' })
  @ApiOkResponse({ type: OrderDto })
  @ApiBadRequestResponse({ description: 'The order is not PENDING, or the plan already has paid months' })
  @ApiConflictResponse({ description: 'A payment system is paying the order right now' })
  @ApiNotFoundResponse()
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<Order> {
    return this.paymentsService.cancel(user.id, id);
  }
}
