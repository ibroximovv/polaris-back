import { BadRequestException, Injectable } from '@nestjs/common';
import type { Faq } from '@nestjs-template/types';
import { BaseService } from '../../common/base/base.service';
import type { CrudRepository } from '../../common/base/crud-repository.interface';
import type { Faq as FaqRecord } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { CreateFaqDto, UpdateFaqDto } from './dto/create-faq.dto';

export type { FaqRecord };

const FAQ_ORDER = [{ position: 'asc' as const }, { created_at: 'asc' as const }];

export function toFaqResponse(record: FaqRecord): Faq {
  return {
    id: record.id,
    question: record.question,
    answer: record.answer,
    position: record.position,
    is_published: record.is_published,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

function createFaqRepository(prisma: PrismaService): CrudRepository<FaqRecord, CreateFaqDto, UpdateFaqDto, string> {
  return {
    findMany: ({ skip, take }) => prisma.faq.findMany({ skip, take, orderBy: FAQ_ORDER }),
    count: () => prisma.faq.count(),
    findById: (id) => prisma.faq.findUnique({ where: { id } }),
    create: (data) => prisma.faq.create({ data }),
    update: (id, data) => prisma.faq.update({ where: { id }, data }),
    delete: async (id) => {
      await prisma.faq.delete({ where: { id } });
    },
  };
}

@Injectable()
export class FaqsService extends BaseService<FaqRecord, CreateFaqDto, UpdateFaqDto, Faq, string> {
  protected readonly entityName = 'FAQ';

  constructor(private readonly prisma: PrismaService) {
    super(createFaqRepository(prisma));
  }

  protected toResponse(record: FaqRecord): Faq {
    return toFaqResponse(record);
  }

  /** Published items for the site (all = admin view, drafts included), in display order. */
  async list(includeDrafts: boolean): Promise<Faq[]> {
    const rows = await this.prisma.faq.findMany({
      where: includeDrafts ? {} : { is_published: true },
      orderBy: FAQ_ORDER,
    });
    return rows.map(toFaqResponse);
  }

  /** Without a position the new item goes last. */
  override async create(dto: CreateFaqDto): Promise<Faq> {
    if (dto.position !== undefined) return super.create(dto);
    const last = await this.prisma.faq.findFirst({ orderBy: { position: 'desc' }, select: { position: true } });
    return super.create({ ...dto, position: last ? last.position + 1 : 0 });
  }

  /** Sets positions 0..n-1 in the given order. The list must contain every FAQ exactly once. */
  async reorder(faqIds: string[]): Promise<Faq[]> {
    const existing = await this.prisma.faq.findMany({ select: { id: true } });
    const known = new Set(existing.map((row) => row.id));
    if (faqIds.length !== known.size || faqIds.some((id) => !known.has(id))) {
      throw new BadRequestException('faq_ids must list every FAQ exactly once');
    }
    await this.prisma.$transaction(
      faqIds.map((id, position) => this.prisma.faq.update({ where: { id }, data: { position } })),
    );
    return this.list(true);
  }
}
