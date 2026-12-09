import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CourseAccessReason } from '@nestjs-template/types';
import { PrismaService } from '../../../prisma/prisma.service';
import type { AuthUser } from '../../auth/auth.types';
import { isStaff } from '../../auth/roles';
import { addDays } from '../installments.utils';
import { INSTALLMENT_CONFIG, type InstallmentConfig } from './installment.config';

export interface CourseAccessState {
  reason: CourseAccessReason;
  has_access: boolean;
  enrolled_at: Date | null;
}

/**
 * "May this student study the course?" (BE-11, BE-13, BE-15): a free course, or an enrollment
 * (a paid order or the first paid installment) without an installment overdue past the grace days.
 * Lessons, tests and assignments call `assertCanStudy` before giving out content.
 */
@Injectable()
export class CourseAccessService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(INSTALLMENT_CONFIG) private readonly config: InstallmentConfig,
  ) {}

  async getState(userId: string, courseId: string, now: Date = new Date()): Promise<CourseAccessState> {
    const course = await this.prisma.course.findUnique({ where: { id: courseId }, select: { price: true } });
    if (!course) throw new NotFoundException(`Course #${courseId} not found`);
    if (Number(course.price) <= 0) return { reason: 'free', has_access: true, enrolled_at: null };

    const enrollment = await this.prisma.enrollment.findUnique({
      where: { user_id_course_id: { user_id: userId, course_id: courseId } },
      select: { created_at: true },
    });
    if (!enrollment) return { reason: 'not_paid', has_access: false, enrolled_at: null };
    if (await this.hasLockingDebt(userId, courseId, now)) {
      return { reason: 'overdue', has_access: false, enrolled_at: enrollment.created_at };
    }
    return { reason: 'paid', has_access: true, enrolled_at: enrollment.created_at };
  }

  async hasAccess(userId: string, courseId: string): Promise<boolean> {
    try {
      return (await this.getState(userId, courseId)).has_access;
    } catch (error) {
      if (error instanceof NotFoundException) return false;
      throw error;
    }
  }

  /** 403 when the student has not paid, or an installment is overdue. Staff always pass. */
  async assertCanStudy(user: AuthUser, courseId: string): Promise<void> {
    if (isStaff(user.role)) return;
    const state = await this.getState(user.id, courseId);
    if (state.reason === 'not_paid') {
      throw new ForbiddenException(`Course #${courseId} is not paid. Buy the course to open its lessons`);
    }
    if (state.reason === 'overdue') {
      throw new ForbiddenException(`Course #${courseId} is closed: an installment is overdue. Pay it to continue`);
    }
  }

  /** An unpaid installment of an active plan is past its due date plus the grace days (and the rule is on). */
  async hasLockingDebt(userId: string, courseId: string, now: Date = new Date()): Promise<boolean> {
    if (!this.config.lockOverdue) return false;
    const debt = await this.prisma.order.findFirst({
      where: {
        user_id: userId,
        course_id: courseId,
        status: 'PENDING',
        plan: { status: 'ACTIVE' },
        due_date: { lt: addDays(now, -this.config.graceDays) },
      },
      select: { id: true },
    });
    return debt !== null;
  }
}
