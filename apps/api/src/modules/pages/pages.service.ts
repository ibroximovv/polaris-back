import { Injectable, NotFoundException } from '@nestjs/common';
import type { Page, PageSummary } from '@nestjs-template/types';
import { BaseService } from '../../common/base/base.service';
import type { CrudRepository } from '../../common/base/crud-repository.interface';
import type { Page as PageRecord } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { CreatePageDto, UpdatePageDto } from './dto/create-page.dto';

export type { PageRecord };

export function toPageSummary(record: Omit<PageRecord, 'content' | 'created_at'>): PageSummary {
  return {
    id: record.id,
    slug: record.slug,
    title: record.title,
    meta_title: record.meta_title,
    meta_description: record.meta_description,
    is_published: record.is_published,
    updated_at: record.updated_at.toISOString(),
  };
}

export function toPageResponse(record: PageRecord): Page {
  return { ...toPageSummary(record), content: record.content, created_at: record.created_at.toISOString() };
}

const summarySelect = {
  id: true,
  slug: true,
  title: true,
  meta_title: true,
  meta_description: true,
  is_published: true,
  updated_at: true,
} as const;

function createPageRepository(prisma: PrismaService): CrudRepository<PageRecord, CreatePageDto, UpdatePageDto, string> {
  return {
    findMany: ({ skip, take }) => prisma.page.findMany({ skip, take, orderBy: { slug: 'asc' } }),
    count: () => prisma.page.count(),
    findById: (id) => prisma.page.findUnique({ where: { id } }),
    create: (data) => prisma.page.create({ data }),
    update: (id, data) => prisma.page.update({ where: { id }, data }),
    delete: async (id) => {
      await prisma.page.delete({ where: { id } });
    },
  };
}

@Injectable()
export class PagesService extends BaseService<PageRecord, CreatePageDto, UpdatePageDto, Page, string> {
  protected readonly entityName = 'Page';

  constructor(private readonly prisma: PrismaService) {
    super(createPageRepository(prisma));
  }

  protected toResponse(record: PageRecord): Page {
    return toPageResponse(record);
  }

  /** Pages without content (menus, sitemap). Drafts only for the admin view. */
  async list(includeDrafts: boolean): Promise<PageSummary[]> {
    const rows = await this.prisma.page.findMany({
      where: includeDrafts ? {} : { is_published: true },
      orderBy: { slug: 'asc' },
      select: summarySelect,
    });
    return rows.map(toPageSummary);
  }

  /** Published page by slug, for the site. */
  async findPublishedBySlug(slug: string): Promise<Page> {
    const page = await this.prisma.page.findFirst({ where: { slug: slug.toLowerCase(), is_published: true } });
    if (!page) throw new NotFoundException(`Page "${slug}" not found`);
    return toPageResponse(page);
  }
}
