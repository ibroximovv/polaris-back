import { Test } from '@nestjs/testing';
import { FaqsController } from './faqs.controller';
import { FaqsService } from './faqs.service';

describe('FaqsController', () => {
  const service = { list: jest.fn(), create: jest.fn(), update: jest.fn(), remove: jest.fn(), reorder: jest.fn() };
  let controller: FaqsController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [FaqsController],
      providers: [{ provide: FaqsService, useValue: service }],
    }).compile();
    controller = moduleRef.get(FaqsController);
  });

  it('delegates every route to the service', async () => {
    service.list.mockResolvedValue(['faq']);
    service.create.mockResolvedValue('created');
    service.update.mockResolvedValue('updated');
    service.reorder.mockResolvedValue(['reordered']);
    await expect(controller.findPublished()).resolves.toEqual(['faq']);
    expect(service.list).toHaveBeenLastCalledWith(false);
    await controller.findAll();
    expect(service.list).toHaveBeenLastCalledWith(true);
    await expect(controller.create({ question: 'Q', answer: 'A' })).resolves.toBe('created');
    await expect(controller.update('f1', { is_published: false })).resolves.toBe('updated');
    await expect(controller.reorder({ faq_ids: ['f1'] })).resolves.toEqual(['reordered']);
    await controller.remove('f1');
    expect(service.remove).toHaveBeenCalledWith('f1');
  });
});
