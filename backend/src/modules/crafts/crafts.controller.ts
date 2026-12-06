import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res, type PipeTransform } from '@nestjs/common';
import {
  completeLessonSchema,
  CRAFTS,
  exerciseWatchedSchema,
  lessonPositionSchema,
  practiceMatchSchema,
  scheduleQuerySchema,
  toggleSchema,
  type CompleteLessonInput,
  type Craft,
  type ExerciseWatchedInput,
  type LessonPositionInput,
  type PracticeMatchQuery,
  type ScheduleQuery,
  type ToggleInput,
} from '@fitcraft/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { badRequest } from '../../common/errors';
import { zod } from '../../common/zod.pipe';
import { CoursesService } from './courses.service';
import { CraftsService } from './crafts.service';
import { ExercisesService } from './exercises.service';
import { LiveClassesService } from './live-classes.service';
import { RoutinesService } from './routines.service';

/** `:craft` is `yoga` or `gym`; anything else is 400 `invalid_craft`. */
class CraftPipe implements PipeTransform<string, Craft> {
  transform(value: string): Craft {
    if (!(CRAFTS as readonly string[]).includes(value)) throw badRequest('invalid_craft', 'Craft is yoga or gym');
    return value as Craft;
  }
}

const craftPipe = new CraftPipe();

const coursesQuerySchema = z.object({ craft: z.enum(CRAFTS).optional() });

/**
 * The Activity page: YogaCraft and GymCraft (the Sports tab uses
 * `/activities`). Every route needs sign-in.
 */
@Controller()
export class CraftsController {
  constructor(
    private readonly crafts: CraftsService,
    private readonly courses: CoursesService,
    private readonly classes: LiveClassesService,
    private readonly exercises: ExercisesService,
    private readonly routines: RoutinesService,
  ) {}

  // ---------------------------------------------------------------- tabs

  @Get('crafts/:craft/home')
  home(@CurrentUser() user: AuthUser, @Param('craft', craftPipe) craft: Craft) {
    return this.crafts.home(user.id, craft);
  }

  @Get('crafts/:craft/schedule')
  schedule(@CurrentUser() user: AuthUser, @Param('craft', craftPipe) craft: Craft, @Query(zod(scheduleQuerySchema)) q: ScheduleQuery) {
    return this.classes.schedule(user.id, craft, q);
  }

  /** Adjust today's practice: one lesson, or null when nothing fits. */
  @Get('crafts/:craft/match')
  match(@CurrentUser() user: AuthUser, @Param('craft', craftPipe) craft: Craft, @Query(zod(practiceMatchSchema)) q: PracticeMatchQuery) {
    return this.courses.match(user.id, craft, q);
  }

  // ---------------------------------------------------------------- courses and lessons

  @Get('courses')
  list(@CurrentUser() user: AuthUser, @Query(zod(coursesQuerySchema)) q: z.infer<typeof coursesQuerySchema>) {
    return this.courses.list(user.id, q.craft);
  }

  @Get('courses/:slug')
  course(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.courses.detail(user.id, slug);
  }

  @Post('courses/:slug/start')
  @HttpCode(200)
  start(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.courses.start(user.id, slug);
  }

  @Get('lessons/:id')
  lesson(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.courses.lesson(user.id, id);
  }

  @Put('lessons/:id/position')
  @HttpCode(204)
  async position(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(lessonPositionSchema)) body: LessonPositionInput) {
    await this.courses.savePosition(user.id, id, body.positionSeconds);
  }

  /** 201 the first time, 200 with the same result when the key is sent again. */
  @Post('lessons/:id/complete')
  async complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(completeLessonSchema)) body: CompleteLessonInput,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { result, created } = await this.courses.complete(user.id, id, body);
    reply.status(created ? 201 : 200);
    return result;
  }

  // ---------------------------------------------------------------- live classes

  @Get('classes/:id')
  liveClass(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.classes.get(user.id, id);
  }

  @Post('classes/:id/remind')
  @HttpCode(200)
  remind(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(toggleSchema)) body: ToggleInput) {
    return this.classes.remind(user.id, id, body.on);
  }

  @Post('class-series/:id/remind')
  @HttpCode(200)
  remindSeries(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(toggleSchema)) body: ToggleInput) {
    return this.classes.remindSeries(user.id, id, body.on);
  }

  // ---------------------------------------------------------------- exercises and routines

  @Get('exercises/:slug')
  exercise(@Param('slug') slug: string) {
    return this.exercises.get(slug);
  }

  /** Your own latest set of this exercise, or null. */
  @Get('exercises/:slug/last-set')
  lastSet(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.exercises.lastSet(user.id, slug);
  }

  @Post('exercises/:slug/watched')
  @HttpCode(204)
  async watched(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(exerciseWatchedSchema)) body: ExerciseWatchedInput) {
    await this.exercises.watched(user.id, slug, body);
  }

  @Get('routines')
  savedRoutines(@CurrentUser() user: AuthUser) {
    return this.routines.list(user.id);
  }

  @Post('routines/:sessionId/save')
  @HttpCode(200)
  saveRoutine(@CurrentUser() user: AuthUser, @Param('sessionId', ParseUUIDPipe) sessionId: string, @Body(zod(toggleSchema)) body: ToggleInput) {
    return this.routines.save(user.id, sessionId, body.on);
  }
}
