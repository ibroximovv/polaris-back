import { Test } from '@nestjs/testing';
import type { User } from '@nestjs-template/types';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

describe('UsersController', () => {
  const usersService = { findOne: jest.fn(), search: jest.fn(), adminCreate: jest.fn(), adminUpdate: jest.fn() };
  let controller: UsersController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [{ provide: UsersService, useValue: usersService }],
    }).compile();
    controller = moduleRef.get(UsersController);
  });

  it('GET /me returns the signed-in user', async () => {
    const user = { id: 'u1', full_name: 'Aziz' } as User;
    usersService.findOne.mockResolvedValue(user);
    await expect(controller.me({ id: 'u1', role: 'USER' })).resolves.toBe(user);
    expect(usersService.findOne).toHaveBeenCalledWith('u1');
  });

  it('admin routes delegate to the service', async () => {
    const actor = { id: 'a1', role: 'ADMIN' as const };
    usersService.search.mockResolvedValue('list');
    usersService.findOne.mockResolvedValue('one');
    usersService.adminCreate.mockResolvedValue('created');
    usersService.adminUpdate.mockResolvedValue('updated');
    const query = { page: 1, limit: 20, sort_order: 'desc' as const };
    await expect(controller.findAll(query)).resolves.toBe('list');
    await expect(controller.findOne('u1')).resolves.toBe('one');
    const dto = { full_name: 'N', phone: '+998901111111', password: 'Secret123' };
    await expect(controller.create(actor, dto)).resolves.toBe('created');
    expect(usersService.adminCreate).toHaveBeenCalledWith(actor, dto);
    await expect(controller.update(actor, 'u1', { is_active: false })).resolves.toBe('updated');
  });
});
