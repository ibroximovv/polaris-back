import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Certificate, CertificateProgress, PaginatedResponse } from '@nestjs-template/types';
import { ApiPaginatedResponse } from '../../common/dto/paginated-response.dto';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { CertificatesService } from './certificates.service';
import { CertificateDto, CertificateProgressDto, CertificateQueryDto, IssueCertificateDto } from './dto/certificate.dto';

@ApiTags('certificates')
@ApiBearerAuth(BEARER_AUTH)
@Controller()
export class CertificatesController {
  constructor(private readonly certificatesService: CertificatesService) {}

  @Get('courses/:courseId/me')
  @ApiOperation({ summary: 'My final score and certificate status in a course (NOT_ELIGIBLE, ELIGIBLE, ISSUED)' })
  @ApiOkResponse({ type: CertificateProgressDto })
  @ApiNotFoundResponse()
  getMine(@CurrentUser() user: AuthUser, @Param('courseId', ParseUUIDPipe) courseId: string): Promise<CertificateProgress> {
    return this.certificatesService.getMine(user, courseId);
  }

  @Get('courses/:courseId/students/:userId')
  @Roles('ADMIN')
  @ApiOperation({ summary: "Admin: a student's final score and certificate status" })
  @ApiOkResponse({ type: CertificateProgressDto })
  getForStudent(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<CertificateProgress> {
    return this.certificatesService.evaluate(userId, courseId);
  }

  @Post('courses/:courseId/recalculate')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin: re-check every student of the course (e.g. after changing weights)' })
  recalculate(@Param('courseId', ParseUUIDPipe) courseId: string): Promise<{ checked: number; eligible: number }> {
    return this.certificatesService.recalculateCourse(courseId);
  }

  @Get()
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: eligible and issued certificates (filters: course_id, status; search by name/phone)' })
  @ApiPaginatedResponse(CertificateDto)
  findAll(@Query() query: CertificateQueryDto): Promise<PaginatedResponse<Certificate>> {
    return this.certificatesService.findAll(query);
  }

  @Patch(':id/issue')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: mark as handed over (notifies the student)' })
  @ApiOkResponse({ type: CertificateDto })
  @ApiBadRequestResponse({ description: 'Already issued' })
  @ApiNotFoundResponse()
  issue(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: IssueCertificateDto,
  ): Promise<Certificate> {
    return this.certificatesService.issue(actor, id, dto.note);
  }

  @Patch(':id/revert')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: undo a mistaken "issued" mark' })
  @ApiOkResponse({ type: CertificateDto })
  @ApiNotFoundResponse()
  revert(@Param('id', ParseUUIDPipe) id: string): Promise<Certificate> {
    return this.certificatesService.revertIssue(id);
  }
}
