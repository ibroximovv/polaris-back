import { Test } from '@nestjs/testing';
import { PaymeController } from './payme.controller';
import { PaymeErrorCode } from './payme.constants';
import { PaymeError } from './payme.error';
import { PaymeService } from './payme.service';

describe('PaymeController', () => {
  const service = { authorize: jest.fn(), handle: jest.fn() };
  let controller: PaymeController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [PaymeController],
      providers: [{ provide: PaymeService, useValue: service }],
    }).compile();
    controller = moduleRef.get(PaymeController);
  });

  it('wraps the result in a JSON-RPC response', async () => {
    service.handle.mockResolvedValue({ allow: true });
    await expect(controller.handle({ id: 7, method: 'CheckPerformTransaction' }, 'Basic x')).resolves.toEqual({
      jsonrpc: '2.0',
      id: 7,
      result: { allow: true },
    });
    expect(service.authorize).toHaveBeenCalledWith('Basic x');
  });

  it('turns a PaymeError into a JSON-RPC error', async () => {
    service.authorize.mockImplementation(() => {
      throw PaymeError.insufficientPrivileges();
    });
    const response = await controller.handle({ id: 1, method: 'CheckTransaction' }, undefined);
    expect(response).toEqual({
      jsonrpc: '2.0',
      id: 1,
      error: expect.objectContaining({ code: PaymeErrorCode.INSUFFICIENT_PRIVILEGES }),
    });
    expect(service.handle).not.toHaveBeenCalled();
  });

  it('answers an unexpected failure with a protocol error instead of throwing', async () => {
    service.handle.mockRejectedValue(new Error('db down'));
    const response = await controller.handle({ id: 2, method: 'PerformTransaction' }, 'Basic x');
    expect(response).toEqual({ jsonrpc: '2.0', id: 2, error: expect.objectContaining({ code: PaymeErrorCode.PARSE_ERROR }) });
  });
});
