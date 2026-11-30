import { Test } from '@nestjs/testing';
import { PagesController } from './pages.controller';
import { PagesService } from './pages.service';

describe('PagesController', () => {
  const service = {
    list: jest.fn(),
    findOne: jest.fn(),
    findPublishedBySlug: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  let controller: PagesController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [PagesController],
      providers: [{ provide: PagesService, useValue: service }],
    }).compile();
    controller = moduleRef.get(PagesController);
  });

  it('delegates every route to the service', async () => {
    service.list.mockResolvedValue(['page']);
    service.findOne.mockResolvedValue('by id');
    service.findPublishedBySlug.mockResolvedValue('by slug');
    service.create.mockResolvedValue('created');
    service.update.mockResolvedValue('updated');
    await expect(controller.findPublished()).resolves.toEqual(['page']);
    expect(service.list).toHaveBeenLastCalledWith(false);
    await controller.findAll();
    expect(service.list).toHaveBeenLastCalledWith(true);
    await expect(controller.findOne('p1')).resolves.toBe('by id');
    await expect(controller.findBySlug('contacts')).resolves.toBe('by slug');
    await expect(controller.create({ slug: 'about', title: 'About' })).resolves.toBe('created');
    await expect(controller.update('p1', { title: 'New' })).resolves.toBe('updated');
    await controller.remove('p1');
    expect(service.remove).toHaveBeenCalledWith('p1');
  });
});
