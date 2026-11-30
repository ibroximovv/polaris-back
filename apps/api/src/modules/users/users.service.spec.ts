import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../auth/auth.types';
import { toUserResponse, type UserRecord, UsersService } from './users.service';

export function makeUserRecord(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: '7f1c2b4e-1d2a-4c3b-9a8e-0f1e2d3c4b5a',
    full_name: 'Aziz Karimov',
    phone: '+998901234567',
    email: 'aziz@example.com',
    password: 'hashed-password',
    role: 'USER',
    is_active: true,
    refresh_token_hash: null,
    last_login_at: null,
    phone_verified_at: null,
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    updated_at: new Date('2026-01-02T00:00:00.000Z'),
    ...overrides,
  };
}

jest.mock('argon2', () => ({ hash: jest.fn(), verify: jest.fn() }));
const hash = argon2.hash as jest.MockedFunction<typeof argon2.hash>;

describe('UsersService', () => {
  const prisma = {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
  let service: UsersService;
  const record = makeUserRecord();

  beforeEach(async () => {
    jest.resetAllMocks();
    hash.mockImplementation(async (value) => `hash(${String(value)})`);
    const moduleRef = await Test.createTestingModule({
      providers: [UsersService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(UsersService);
  });

  describe('toUserResponse', () => {
    it('drops hashes and serializes dates', () => {
      const user = toUserResponse(makeUserRecord({ last_login_at: new Date('2026-01-03T00:00:00.000Z') }));
      expect(user).toEqual({
        id: record.id,
        full_name: 'Aziz Karimov',
        phone: '+998901234567',
        email: 'aziz@example.com',
        role: 'USER',
        is_active: true,
        last_login_at: '2026-01-03T00:00:00.000Z',
        phone_verified_at: null,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
      });
      expect(user).not.toHaveProperty('password');
      expect(user).not.toHaveProperty('refresh_token_hash');
    });
  });

  describe('findOne', () => {
    it('returns the public user', async () => {
      prisma.user.findUnique.mockResolvedValue(record);
      await expect(service.findOne(record.id)).resolves.toEqual(toUserResponse(record));
      expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: record.id } });
    });

    it('throws NotFoundException when missing', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.findOne('missing')).rejects.toThrow(new NotFoundException('User #missing not found'));
    });
  });

  describe('findByPhone / findByEmail / findByIdOrNull', () => {
    it('looks the user up by the unique field', async () => {
      prisma.user.findUnique.mockResolvedValue(record);
      await expect(service.findByPhone(record.phone)).resolves.toBe(record);
      await expect(service.findByEmail('aziz@example.com')).resolves.toBe(record);
      await expect(service.findByIdOrNull(record.id)).resolves.toBe(record);
      expect(prisma.user.findUnique.mock.calls).toEqual([
        [{ where: { phone: record.phone } }],
        [{ where: { email: 'aziz@example.com' } }],
        [{ where: { id: record.id } }],
      ]);
    });

    it('returns null when nothing matches', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.findByPhone('+998900000000')).resolves.toBeNull();
      await expect(service.findByEmail('none@example.com')).resolves.toBeNull();
      await expect(service.findByIdOrNull('missing')).resolves.toBeNull();
    });
  });

  describe('findRecordById', () => {
    it('returns the raw record', async () => {
      prisma.user.findUnique.mockResolvedValue(record);
      await expect(service.findRecordById(record.id)).resolves.toBe(record);
    });

    it('throws NotFoundException when missing', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.findRecordById('missing')).rejects.toThrow(NotFoundException);
    });
  });

  describe('createRecord', () => {
    const data = { full_name: 'Aziz Karimov', phone: '+998901234567', email: null, password: 'hash' };

    it('creates the user', async () => {
      prisma.user.create.mockResolvedValue(record);
      await expect(service.createRecord(data)).resolves.toBe(record);
      expect(prisma.user.create).toHaveBeenCalledWith({ data });
    });

    it('maps a unique violation (P2002) to ConflictException', async () => {
      prisma.user.create.mockRejectedValue({ code: 'P2002', meta: {} });
      await expect(service.createRecord(data)).rejects.toThrow(ConflictException);
    });
  });

  describe('updateRecord', () => {
    it('updates the user', async () => {
      prisma.user.update.mockResolvedValue(record);
      await expect(service.updateRecord(record.id, { refresh_token_hash: null })).resolves.toBe(record);
      expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: record.id }, data: { refresh_token_hash: null } });
    });

    it('maps a missing record (P2025) to NotFoundException', async () => {
      prisma.user.update.mockRejectedValue({ code: 'P2025' });
      await expect(service.updateRecord('missing', { full_name: 'X' })).rejects.toThrow(
        new NotFoundException('User #missing not found'),
      );
    });
  });

  describe('admin', () => {
    const admin: AuthUser = { id: 'a1', role: 'ADMIN' };
    const superAdmin: AuthUser = { id: 's1', role: 'SUPER_ADMIN' };
    const query = { page: 1, limit: 20, sort_order: 'desc' as const };

    it('search filters by text, role and flags', async () => {
      prisma.user.findMany.mockResolvedValue([record]);
      prisma.user.count.mockResolvedValue(1);
      const result = await service.search({ ...query, search: 'aziz', role: 'USER', is_active: true, phone_verified: false });
      expect(result.meta.total).toBe(1);
      expect(prisma.user.findMany.mock.calls[0][0].where).toMatchObject({
        role: 'USER',
        is_active: true,
        phone_verified_at: null,
        OR: expect.any(Array),
      });
      await expect(service.search({ ...query, sort_by: 'password' })).rejects.toThrow(BadRequestException);
    });

    it('admins create students, not staff', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockImplementation(async ({ data }) => makeUserRecord(data));
      const dto = { full_name: 'New', phone: '+998901111111', password: 'Secret123' };
      await expect(service.adminCreate(admin, dto)).resolves.toMatchObject({ role: 'USER' });
      expect(prisma.user.create.mock.calls[0][0].data.password).toBe('hash(Secret123)');
      await expect(service.adminCreate(admin, { ...dto, role: 'ADMIN' })).rejects.toThrow(ForbiddenException);
      await expect(service.adminCreate(superAdmin, { ...dto, role: 'ADMIN' })).resolves.toMatchObject({ role: 'ADMIN' });
    });

    it('adminCreate rejects a taken phone', async () => {
      prisma.user.findUnique.mockResolvedValue(record);
      await expect(
        service.adminCreate(admin, { full_name: 'X', phone: record.phone, password: 'Secret123' }),
      ).rejects.toThrow(ConflictException);
    });

    it('blocking signs the user out', async () => {
      prisma.user.findUnique.mockResolvedValue(record);
      prisma.user.update.mockImplementation(async ({ data }) => makeUserRecord(data));
      await service.adminUpdate(admin, record.id, { is_active: false });
      expect(prisma.user.update.mock.calls[0][0].data).toEqual({ is_active: false, refresh_token_hash: null });
    });

    it('only a super admin edits staff and roles', async () => {
      const staff = makeUserRecord({ id: 'a2', role: 'ADMIN' });
      prisma.user.findUnique.mockResolvedValue(staff);
      await expect(service.adminUpdate(admin, 'a2', { full_name: 'X' })).rejects.toThrow(ForbiddenException);

      prisma.user.findUnique.mockResolvedValue(record);
      await expect(service.adminUpdate(admin, record.id, { role: 'ADMIN' })).rejects.toThrow(ForbiddenException);

      prisma.user.update.mockImplementation(async ({ data }) => makeUserRecord(data));
      await expect(service.adminUpdate(superAdmin, record.id, { role: 'ADMIN' })).resolves.toMatchObject({
        role: 'ADMIN',
      });
    });

    it('nobody changes their own role or blocks themselves', async () => {
      prisma.user.findUnique.mockResolvedValue(makeUserRecord({ id: 's1', role: 'SUPER_ADMIN' }));
      await expect(service.adminUpdate(superAdmin, 's1', { role: 'USER' })).rejects.toThrow(BadRequestException);
      await expect(service.adminUpdate(superAdmin, 's1', { is_active: false })).rejects.toThrow(BadRequestException);
    });

    it('adminUpdate throws for a missing user', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.adminUpdate(admin, 'missing', { full_name: 'X' })).rejects.toThrow(NotFoundException);
    });
  });
});
