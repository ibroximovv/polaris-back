import { Test } from '@nestjs/testing';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';

describe('AssignmentsController', () => {
  const service = {
    findForModule: jest.fn(),
    upsert: jest.fn(),
    listSubmissions: jest.fn(),
    getSubmission: jest.fn(),
    review: jest.fn(),
    addFeedback: jest.fn(),
    updateFeedback: jest.fn(),
    removeFeedback: jest.fn(),
    submit: jest.fn(),
    mySubmissions: jest.fn(),
    remove: jest.fn(),
  };
  const user = { id: 'u1', role: 'USER' as const };
  let controller: AssignmentsController;

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [AssignmentsController],
      providers: [{ provide: AssignmentsService, useValue: service }],
    }).compile();
    controller = moduleRef.get(AssignmentsController);
  });

  it('delegates every route to the service', async () => {
    for (const [name, value] of Object.entries(service)) value.mockResolvedValue(name);
    await expect(controller.findForModule(user, 'm1')).resolves.toBe('findForModule');
    await expect(controller.upsert('m1', { title: 'T', instructions: 'I' })).resolves.toBe('upsert');
    await expect(controller.listSubmissions({ page: 1, limit: 20, sort_order: 'desc' })).resolves.toBe('listSubmissions');
    await expect(controller.getSubmission(user, 's1')).resolves.toBe('getSubmission');
    await expect(controller.review(user, 's1', { score: 1 })).resolves.toBe('review');
    await expect(controller.addFeedback(user, 's1', { kind: 'OTHER', comment: 'c' })).resolves.toBe('addFeedback');
    await expect(controller.updateFeedback('f1', { comment: 'c' })).resolves.toBe('updateFeedback');
    await controller.removeFeedback('f1');
    await expect(controller.submit(user, 'as1', { upload_id: 'up1', language: 'en' })).resolves.toBe('submit');
    await expect(controller.mySubmissions(user, 'as1')).resolves.toBe('mySubmissions');
    await controller.remove('as1');
    expect(service.remove).toHaveBeenCalledWith('as1');
    expect(service.submit).toHaveBeenCalledWith(user, 'as1', { upload_id: 'up1', language: 'en' });
  });
});
