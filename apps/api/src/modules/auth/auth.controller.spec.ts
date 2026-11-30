import { Test } from '@nestjs/testing';
import type { AuthResponse, AuthTokens } from '@nestjs-template/types';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  const authService = {
    register: jest.fn(),
    login: jest.fn(),
    refresh: jest.fn(),
    logout: jest.fn(),
    forgotPassword: jest.fn(),
    resetPassword: jest.fn(),
    sendPhoneCode: jest.fn(),
    verifyPhone: jest.fn(),
  };
  let controller: AuthController;
  const response = { user: { id: 'u1' }, tokens: { access_token: 'a' } } as AuthResponse;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();
    controller = moduleRef.get(AuthController);
  });

  it('register delegates to the service', async () => {
    const dto = { full_name: 'Aziz', phone: '+998901234567', password: 'Secret123' };
    authService.register.mockResolvedValue(response);
    await expect(controller.register(dto)).resolves.toBe(response);
    expect(authService.register).toHaveBeenCalledWith(dto);
  });

  it('login delegates to the service', async () => {
    const dto = { phone: '+998901234567', password: 'Secret123' };
    authService.login.mockResolvedValue(response);
    await expect(controller.login(dto)).resolves.toBe(response);
    expect(authService.login).toHaveBeenCalledWith(dto);
  });

  it('refresh passes the refresh token', async () => {
    const tokens = { access_token: 'a2' } as AuthTokens;
    authService.refresh.mockResolvedValue(tokens);
    await expect(controller.refresh({ refresh_token: 'r' })).resolves.toBe(tokens);
    expect(authService.refresh).toHaveBeenCalledWith('r');
  });

  it('logout revokes the current user', async () => {
    authService.logout.mockResolvedValue(undefined);
    await controller.logout({ id: 'u1', role: 'USER' });
    expect(authService.logout).toHaveBeenCalledWith('u1');
  });

  it('password and phone routes delegate to the service', async () => {
    const sent = { expires_in: 300, resend_in: 60 };
    const user = { id: 'u1', role: 'USER' as const };
    authService.forgotPassword.mockResolvedValue(sent);
    authService.sendPhoneCode.mockResolvedValue(sent);
    authService.verifyPhone.mockResolvedValue({ id: 'u1' });
    await expect(controller.forgotPassword({ phone: '+998901234567' })).resolves.toBe(sent);
    const reset = { phone: '+998901234567', code: '123456', new_password: 'NewSecret123' };
    await controller.resetPassword(reset);
    expect(authService.resetPassword).toHaveBeenCalledWith(reset);
    await expect(controller.sendPhoneCode(user)).resolves.toBe(sent);
    await expect(controller.verifyPhone(user, { code: '123456' })).resolves.toEqual({ id: 'u1' });
    expect(authService.verifyPhone).toHaveBeenCalledWith('u1', '123456');
  });
});
