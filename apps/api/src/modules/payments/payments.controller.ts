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
  AdminOrder,
  CourseAccess,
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
  AdminOrderDto,
  CheckoutDto,
  CourseAccessDto,
  OrderDto,
  OrderQueryDto,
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
    summary: 'Start paying for a course: returns the order and the Payme checkout link',
    description:
      'Reuses the unpaid order of the course when its amount still matches the price. The link only opens ' +
      "Payme's page; the order becomes PAID (and the course opens) when Payme confirms the payment.",
  })
  @ApiOkResponse({ type: PaymentCheckoutDto })
  @ApiBadRequestResponse({ description: 'Free course, or online payment is not configured' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Already paid, or a payment is in progress' })
  checkout(@CurrentUser() user: AuthUser, @Body() dto: CheckoutDto): Promise<PaymentCheckout> {
    return this.paymentsService.checkout(user, dto);
  }

  @Get('courses/:courseId/access')
  @ApiOperation({ summary: 'Do I have access to the course (free or paid), and my unpaid order if any' })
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
  @ApiOperation({ summary: 'Admin: all orders (filters: status, course_id, user_id; search by name/phone)' })
  @ApiPaginatedResponse(AdminOrderDto)
  findAll(@Query() query: OrderQueryDto): Promise<PaginatedResponse<AdminOrder>> {
    return this.paymentsService.findAll(query);
  }

  @Get('transactions')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: Payme transaction journal (filters: state, order_id; search by Payme id)' })
  @ApiPaginatedResponse(PaymeTransactionDto)
  findTransactions(@Query() query: PaymeTransactionQueryDto): Promise<PaginatedResponse<PaymeTransactionRecord>> {
    return this.paymentsService.findTransactions(query);
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'One order (the owner, or staff)' })
  @ApiOkResponse({ type: OrderDto })
  @ApiNotFoundResponse()
  getOne(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<Order | AdminOrder> {
    return this.paymentsService.getOne(user, id);
  }

  @Patch('orders/:id/cancel')
  @ApiOperation({ summary: 'Cancel my unpaid order' })
  @ApiOkResponse({ type: OrderDto })
  @ApiBadRequestResponse({ description: 'The order is not PENDING' })
  @ApiConflictResponse({ description: 'Payme is paying the order right now' })
  @ApiNotFoundResponse()
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<Order> {
    return this.paymentsService.cancel(user.id, id);
  }
}
