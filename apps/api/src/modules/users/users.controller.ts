import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { PaginatedResponse, User } from '@nestjs-template/types';
import { ApiPaginatedResponse } from '../../common/dto/paginated-response.dto';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { Roles } from '../auth/decorators/roles.decorator';
import { AdminCreateUserDto, AdminUpdateUserDto } from './dto/admin-user.dto';
import { UserQueryDto } from './dto/user-query.dto';
import { UserDto } from './dto/user.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth(BEARER_AUTH)
@Controller()
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get the signed-in user' })
  @ApiOkResponse({ type: UserDto })
  @ApiUnauthorizedResponse()
  me(@CurrentUser() user: AuthUser): Promise<User> {
    return this.usersService.findOne(user.id);
  }

  @Get()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: users with search (name, phone, email) and filters; sort_by: created_at, full_name, last_login_at' })
  @ApiPaginatedResponse(UserDto)
  findAll(@Query() query: UserQueryDto): Promise<PaginatedResponse<User>> {
    return this.usersService.search(query);
  }

  @Get(':id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: a user' })
  @ApiOkResponse({ type: UserDto })
  @ApiNotFoundResponse()
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<User> {
    return this.usersService.findOne(id);
  }

  @Post()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: create a user (staff accounts only by a super admin)' })
  @ApiCreatedResponse({ type: UserDto })
  @ApiConflictResponse()
  @ApiForbiddenResponse()
  create(@CurrentUser() actor: AuthUser, @Body() dto: AdminCreateUserDto): Promise<User> {
    return this.usersService.adminCreate(actor, dto);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: edit, block (is_active=false) or set a password; roles only by a super admin' })
  @ApiOkResponse({ type: UserDto })
  @ApiNotFoundResponse()
  @ApiForbiddenResponse()
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminUpdateUserDto,
  ): Promise<User> {
    return this.usersService.adminUpdate(actor, id, dto);
  }
}
