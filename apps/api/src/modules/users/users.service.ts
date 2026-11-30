import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import type { PaginatedResponse, User } from '@nestjs-template/types';
import * as argon2 from 'argon2';
import { BaseService, buildPaginationMeta } from '../../common/base/base.service';
import type { CrudRepository } from '../../common/base/crud-repository.interface';
import type { Prisma, User as UserRecord } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { isStaff } from '../auth/roles';
import type { AdminCreateUserDto, AdminUpdateUserDto } from './dto/admin-user.dto';
import type { UserQueryDto } from './dto/user-query.dto';

export type { UserRecord };

/** Data needed to create a user. The password is already hashed by the caller (AuthService). */
export interface CreateUserData {
  full_name: string;
  phone: string;
  email?: string | null;
  /** argon2 hash of the password. */
  password: string;
  role?: UserRecord['role'];
}

export type UpdateUserData = Partial<
  Pick<
    UserRecord,
    'full_name' | 'email' | 'is_active' | 'refresh_token_hash' | 'last_login_at' | 'password' | 'phone_verified_at'
  >
>;

export function toUserResponse(record: UserRecord): User {
  return {
    id: record.id,
    full_name: record.full_name,
    phone: record.phone,
    email: record.email,
    role: record.role,
    is_active: record.is_active,
    last_login_at: record.last_login_at?.toISOString() ?? null,
    phone_verified_at: record.phone_verified_at?.toISOString() ?? null,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

function createUserRepository(prisma: PrismaService): CrudRepository<UserRecord, CreateUserData, UpdateUserData, string> {
  return {
    findMany: ({ skip, take, sortBy, sortOrder }) =>
      prisma.user.findMany({ skip, take, orderBy: { [sortBy ?? 'created_at']: sortOrder } }),
    count: () => prisma.user.count(),
    findById: (id) => prisma.user.findUnique({ where: { id } }),
    create: (data) => prisma.user.create({ data }),
    update: (id, data) => prisma.user.update({ where: { id }, data }),
    delete: async (id) => {
      await prisma.user.delete({ where: { id } });
    },
  };
}

@Injectable()
export class UsersService extends BaseService<UserRecord, CreateUserData, UpdateUserData, User, string> {
  protected readonly entityName = 'User';
  protected readonly sortableFields = ['created_at', 'full_name', 'last_login_at'];

  constructor(private readonly prisma: PrismaService) {
    super(createUserRepository(prisma));
  }

  protected toResponse(record: UserRecord): User {
    return toUserResponse(record);
  }

  /** Raw record (with hashes) for authentication. Returns null so the caller decides the error. */
  findByPhone(phone: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({ where: { phone } });
  }

  findByEmail(email: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findByIdOrNull(id: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /** Raw record (with hashes) or NotFoundException. */
  findRecordById(id: string): Promise<UserRecord> {
    return this.findEntityOrFail(id);
  }

  /** Creates a user and returns the raw record (AuthService signs tokens for it right away). */
  async createRecord(data: CreateUserData): Promise<UserRecord> {
    try {
      return await this.prisma.user.create({ data });
    } catch (error) {
      throw this.mapError(error);
    }
  }

  async updateRecord(id: string, data: UpdateUserData): Promise<UserRecord> {
    try {
      return await this.prisma.user.update({ where: { id }, data });
    } catch (error) {
      throw this.mapError(error, id);
    }
  }

  /** Admin list with search (name, phone, email) and filters. */
  async search(query: UserQueryDto): Promise<PaginatedResponse<User>> {
    const { page, limit, sort_by: sortBy, sort_order: sortOrder, search, role, is_active, phone_verified } = query;
    if (sortBy !== undefined && !this.sortableFields.includes(sortBy)) {
      throw new BadRequestException(`Cannot sort User by "${sortBy}". Allowed: ${this.sortableFields.join(', ')}`);
    }
    const text = search?.trim();
    const where: Prisma.UserWhereInput = {
      ...(role ? { role } : {}),
      ...(is_active !== undefined ? { is_active } : {}),
      ...(phone_verified !== undefined ? { phone_verified_at: phone_verified ? { not: null } : null } : {}),
      ...(text
        ? {
            OR: [
              { full_name: { contains: text, mode: 'insensitive' } },
              { phone: { contains: text.replace(/[\s\-()]/g, '') } },
              { email: { contains: text, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy ?? 'created_at']: sortOrder },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { data: items.map(toUserResponse), meta: buildPaginationMeta(page, limit, total) };
  }

  /** Admins create students; only SUPER_ADMIN creates staff. */
  async adminCreate(actor: AuthUser, dto: AdminCreateUserDto): Promise<User> {
    const role = dto.role ?? 'USER';
    if (isStaff(role) && actor.role !== 'SUPER_ADMIN') {
      throw new ForbiddenException('Only a super admin can create staff accounts');
    }
    if (await this.findByPhone(dto.phone)) throw new ConflictException('Phone number is already registered');
    const record = await this.createRecord({
      full_name: dto.full_name,
      phone: dto.phone,
      email: dto.email ?? null,
      password: await argon2.hash(dto.password),
      role,
    });
    this.logger.log(`User ${record.id} (${role}) created by ${actor.id}`);
    return toUserResponse(record);
  }

  /**
   * Admins edit students only; SUPER_ADMIN edits anyone and changes roles. Nobody changes their
   * own role or blocks themselves. Blocking or a new password signs the user out everywhere.
   */
  async adminUpdate(actor: AuthUser, id: string, dto: AdminUpdateUserDto): Promise<User> {
    const target = await this.findEntityOrFail(id);
    const isSuper = actor.role === 'SUPER_ADMIN';
    if (!isSuper && isStaff(target.role)) throw new ForbiddenException('Only a super admin can edit staff accounts');
    if (dto.role !== undefined && dto.role !== target.role) {
      if (!isSuper) throw new ForbiddenException('Only a super admin can change roles');
      if (target.id === actor.id) throw new BadRequestException('You cannot change your own role');
    }
    if (dto.is_active === false && target.id === actor.id) throw new BadRequestException('You cannot block yourself');
    if (dto.email && dto.email !== target.email && (await this.findByEmail(dto.email))) {
      throw new ConflictException('Email is already registered');
    }

    const signOut = dto.is_active === false || dto.password !== undefined;
    const data: Prisma.UserUpdateInput = {
      ...(dto.full_name !== undefined ? { full_name: dto.full_name } : {}),
      ...(dto.email !== undefined ? { email: dto.email || null } : {}),
      ...(dto.role !== undefined ? { role: dto.role } : {}),
      ...(dto.is_active !== undefined ? { is_active: dto.is_active } : {}),
      ...(dto.password !== undefined ? { password: await argon2.hash(dto.password) } : {}),
      ...(signOut ? { refresh_token_hash: null } : {}),
    };
    try {
      return toUserResponse(await this.prisma.user.update({ where: { id }, data }));
    } catch (error) {
      throw this.mapError(error, id);
    }
  }
}
