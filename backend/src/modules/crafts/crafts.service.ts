import { Injectable } from '@nestjs/common';
import type { Craft, CraftHome } from '@fitcraft/shared';
import { CraftContext } from './context';
import { CoursesService } from './courses.service';
import { LiveClassesService } from './live-classes.service';

/** One call per Activity tab: YogaCraft (live, continue, courses) and GymCraft (live, next workout, courses). */
@Injectable()
export class CraftsService {
  constructor(
    private readonly ctx: CraftContext,
    private readonly courses: CoursesService,
    private readonly classes: LiveClassesService,
  ) {}

  async home(userId: string, craft: Craft): Promise<CraftHome> {
    const v = await this.ctx.viewer(userId);
    const { live, laterToday } = await this.classes.forHome(v, craft);
    const cat = await this.courses.catalog(v, craft);
    return {
      craft,
      live,
      laterToday,
      continue: craft === 'yoga' ? await this.courses.continueFor(v, craft, cat) : null,
      nextWorkout: craft === 'gym' ? await this.courses.nextWorkoutFor(v, cat) : null,
      courses: cat.courses.map((c) => cat.cards.get(c.id)!),
      premium: v.premium,
    };
  }
}
