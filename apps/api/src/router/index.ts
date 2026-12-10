import { Module, type Type } from '@nestjs/common';
import { RouterModule, type RouteTree, type Routes } from '@nestjs/core';
import { AssignmentsModule } from '../modules/assignments/assignments.module';
import { AuditLogsModule } from '../modules/audit-logs/audit-logs.module';
import { AuthModule } from '../modules/auth/auth.module';
import { CertificatesModule } from '../modules/certificates/certificates.module';
import { CourseModulesModule } from '../modules/course-modules/course-modules.module';
import { CoursesModule } from '../modules/courses/courses.module';
import { FaqsModule } from '../modules/faqs/faqs.module';
import { LessonTestsModule } from '../modules/lesson-tests/lesson-tests.module';
import { LessonsModule } from '../modules/lessons/lessons.module';
import { MaintenanceModule } from '../modules/maintenance/maintenance.module';
import { NotificationsModule } from '../modules/notifications/notifications.module';
import { PagesModule } from '../modules/pages/pages.module';
import { PaymentsModule } from '../modules/payments/payments.module';
import { ProgressModule } from '../modules/progress/progress.module';
import { ReportsModule } from '../modules/reports/reports.module';
import { UploadsModule } from '../modules/uploads/uploads.module';
import { UsersModule } from '../modules/users/users.module';

/**
 * Every feature route of the API is declared here, and only here.
 *
 * - Feature controllers use `@Controller()` (or a sub-path) without the module prefix;
 *   the prefix comes from this tree.
 * - A module listed here is imported automatically, so it is NOT added to AppModule.
 * - Final URL: `/<API_PREFIX>/<version>/<path>/...`, e.g. `GET /api/v1/tours/12`.
 *
 * Example:
 * ```ts
 * { path: 'v1', children: [
 *   { path: 'auth', module: AuthModule },
 *   { path: 'tours', module: ToursModule, children: [{ path: ':tourId/reviews', module: ReviewsModule }] },
 * ] }
 * ```
 */
export const appRoutes: Routes = [
  {
    path: 'v1',
    children: [
      { path: 'auth', module: AuthModule },
      { path: 'users', module: UsersModule },
      { path: 'courses', module: CoursesModule },
      { path: 'modules', module: CourseModulesModule },
      { path: 'lessons', module: LessonsModule },
      { path: 'tests', module: LessonTestsModule },
      { path: 'progress', module: ProgressModule },
      { path: 'assignments', module: AssignmentsModule },
      { path: 'uploads', module: UploadsModule },
      { path: 'faqs', module: FaqsModule },
      { path: 'pages', module: PagesModule },
      { path: 'audit-logs', module: AuditLogsModule },
      { path: 'notifications', module: NotificationsModule },
      { path: 'certificates', module: CertificatesModule },
      { path: 'maintenance', module: MaintenanceModule },
      { path: 'reports', module: ReportsModule },
      { path: 'payments', module: PaymentsModule },
    ],
  },
];

/** Collects every module referenced in the route tree (depth-first, de-duplicated). */
export function collectRouteModules(routes: Routes): Type<unknown>[] {
  const modules = new Set<Type<unknown>>();
  const visit = (nodes: (RouteTree | Type<unknown>)[]): void => {
    for (const node of nodes) {
      if (typeof node === 'function') {
        modules.add(node);
        continue;
      }
      if (node.module) modules.add(node.module);
      if (node.children) visit(node.children);
    }
  };
  visit(routes);
  return [...modules];
}

@Module({
  imports: [RouterModule.register(appRoutes), ...collectRouteModules(appRoutes)],
})
export class AppRouterModule {}
