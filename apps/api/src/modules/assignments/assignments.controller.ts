import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  PartialType,
} from '@nestjs/swagger';
import type { Assignment, AssignmentForStudent, FeedbackItem, PaginatedResponse, Submission } from '@nestjs-template/types';
import { ApiPaginatedResponse } from '../../common/dto/paginated-response.dto';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { AssignmentsService } from './assignments.service';
import {
  CreateSubmissionDto,
  FeedbackItemDto,
  ReviewSubmissionDto,
  SubmissionQueryDto,
  UpsertAssignmentDto,
} from './dto/assignment.dto';
import {
  AssignmentDto,
  AssignmentForStudentDto,
  FeedbackItemResponseDto,
  SubmissionDto,
} from './dto/assignment-response.dto';

class UpdateFeedbackItemDto extends PartialType(FeedbackItemDto) {}

@ApiTags('assignments')
@ApiBearerAuth(BEARER_AUTH)
@Controller()
export class AssignmentsController {
  constructor(private readonly assignmentsService: AssignmentsService) {}

  // --- Assignment of a module --------------------------------------------------------

  @Get('modules/:moduleId')
  @ApiOperation({ summary: "The module's assignment with my attempts (open after every lesson of the module)" })
  @ApiOkResponse({ type: AssignmentForStudentDto })
  @ApiForbiddenResponse({ description: 'Lessons of the module are not completed yet' })
  @ApiNotFoundResponse()
  findForModule(
    @CurrentUser() user: AuthUser,
    @Param('moduleId', ParseUUIDPipe) moduleId: string,
  ): Promise<AssignmentForStudent> {
    return this.assignmentsService.findForModule(user, moduleId);
  }

  @Put('modules/:moduleId')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: create or update the assignment of a module' })
  @ApiOkResponse({ type: AssignmentDto })
  @ApiNotFoundResponse()
  upsert(@Param('moduleId', ParseUUIDPipe) moduleId: string, @Body() dto: UpsertAssignmentDto): Promise<Assignment> {
    return this.assignmentsService.upsert(moduleId, dto);
  }

  // --- Submissions (review queue first: fixed paths before :id) -------------------------

  @Get('submissions')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: submissions (status=READY is the review queue; filters: course, assignment, user)' })
  @ApiPaginatedResponse(SubmissionDto)
  listSubmissions(@Query() query: SubmissionQueryDto): Promise<PaginatedResponse<Submission>> {
    return this.assignmentsService.listSubmissions(query);
  }

  @Get('submissions/:id')
  @ApiOperation({ summary: 'A submission with its video link and feedback (owner or staff)' })
  @ApiOkResponse({ type: SubmissionDto })
  @ApiNotFoundResponse()
  getSubmission(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<Submission> {
    return this.assignmentsService.getSubmission(user, id);
  }

  @Patch('submissions/:id/review')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: give points and a comment (notifies the student, updates the certificate score)' })
  @ApiOkResponse({ type: SubmissionDto })
  @ApiBadRequestResponse()
  review(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewSubmissionDto,
  ): Promise<Submission> {
    return this.assignmentsService.review(actor, id, dto);
  }

  @Post('submissions/:id/feedback')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: add a remark, optionally at a moment of the video' })
  @ApiCreatedResponse({ type: FeedbackItemResponseDto })
  addFeedback(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FeedbackItemDto,
  ): Promise<FeedbackItem> {
    return this.assignmentsService.addFeedback(actor, id, dto);
  }

  @Patch('feedback/:id')
  @Roles('ADMIN')
  @ApiOperation({ summary: 'Admin: edit a remark' })
  @ApiOkResponse({ type: FeedbackItemResponseDto })
  updateFeedback(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateFeedbackItemDto): Promise<FeedbackItem> {
    return this.assignmentsService.updateFeedback(id, dto);
  }

  @Delete('feedback/:id')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Admin: delete a remark' })
  @ApiNoContentResponse()
  removeFeedback(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.assignmentsService.removeFeedback(id);
  }

  // --- By assignment id -------------------------------------------------------------

  @Post(':id/submissions')
  @ApiOperation({ summary: 'Submit my video (a READY upload of mine) in the chosen language; it is checked in the background' })
  @ApiCreatedResponse({ type: SubmissionDto })
  @ApiForbiddenResponse({ description: 'Not open yet or no attempts left' })
  submit(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateSubmissionDto,
  ): Promise<Submission> {
    return this.assignmentsService.submit(user, id, dto);
  }

  @Get(':id/submissions/me')
  @ApiOperation({ summary: 'My submissions of the assignment, newest first' })
  @ApiOkResponse({ type: [SubmissionDto] })
  mySubmissions(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<Submission[]> {
    return this.assignmentsService.mySubmissions(user, id);
  }

  @Delete(':id')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Admin: delete the assignment with every submission and video' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.assignmentsService.remove(id);
  }
}
