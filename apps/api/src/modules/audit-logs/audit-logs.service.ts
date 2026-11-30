import { Injectable, Logger } from '@nestjs/common';
import type { AuditLog, PaginatedResponse, UserRole } from '@nestjs-template/types';
import { buildPaginationMeta } from '../../common/base/base.service';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuditLogQueryDto } from './dto/audit-log-query.dto';

export interface AuditEntry {
  actor_id: string;
  actor_role: UserRole;
  action: string;
  entity: string;
  entity_id: string | null;
  changes: unknown;
  status_code: number;
  ip: string | null;
  user_agent: string | null;
}

const withActor = { actor: { select: { id: true, full_name: true, phone: true } } } as const;
type AuditRow = Prisma.AuditLogGetPayload<{ include: typeof withActor }>;

export function toAuditLogResponse(row: AuditRow): AuditLog {
  return {
    id: row.id,
    actor: row.actor,
    actor_role: row.actor_role,
    action: row.action,
    entity: row.entity,
    entity_id: row.entity_id,
    changes: row.changes,
    status_code: row.status_code,
    ip: row.ip,
    user_agent: row.user_agent,
    created_at: row.created_at.toISOString(),
  };
}

@Injectable()
export class AuditLogsService {
  private readonly logger = new Logger(AuditLogsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Fire and forget: a failed audit write is logged and never breaks the request. */
  record(entry: AuditEntry): void {
    this.prisma.auditLog
      .create({
        data: {
          ...entry,
          changes: entry.changes === null ? Prisma.DbNull : (entry.changes as Prisma.InputJsonValue),
        },
      })
      .catch((error: unknown) => {
        this.logger.error(`Audit log write failed: ${error instanceof Error ? error.message : String(error)}`);
      });
  }

  async findAll(query: AuditLogQueryDto): Promise<PaginatedResponse<AuditLog>> {
    const { page, limit, sort_order: sortOrder, actor_id, entity, entity_id, from, to, search } = query;
    const where: Prisma.AuditLogWhereInput = {
      ...(actor_id ? { actor_id } : {}),
      ...(entity ? { entity } : {}),
      ...(entity_id ? { entity_id } : {}),
      ...(from || to ? { created_at: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}),
      ...(search ? { action: { contains: search, mode: 'insensitive' } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: withActor,
        orderBy: { created_at: sortOrder },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { data: rows.map(toAuditLogResponse), meta: buildPaginationMeta(page, limit, total) };
  }
}
