import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { awarenessSearchSchema, type AwarenessSearchQuery } from '@fitcraft/shared';
import { z } from 'zod';
import { zod } from '../../common/zod.pipe';
import { AwarenessService } from './awareness.service';

const emptyAsMissing = (v: unknown) => (v === '' ? undefined : v);
const catalogueQuerySchema = z.object({ topic: z.preprocess(emptyAsMissing, z.string().trim().min(1).max(80).optional()) });

/**
 * Awareness (Home → fourth dot): curated health knowledge, never a diagnosis.
 * Every route needs sign-in. A search is matched but never stored or logged
 * (see common/redact.ts); recent searches live only on the phone.
 */
@Controller('awareness')
export class AwarenessController {
  constructor(private readonly awareness: AwarenessService) {}

  @Get('home')
  home() {
    return this.awareness.home();
  }

  @Get('sections/:section')
  section(@Param('section') section: string, @Query(zod(catalogueQuerySchema)) q: z.infer<typeof catalogueQuerySchema>) {
    return this.awareness.catalogue(section, q.topic ?? null);
  }

  /**
   * A POST so the concern travels in the body: URLs end up in hosting and
   * proxy access logs, bodies don't. Reads only; nothing is created.
   */
  @Post('search')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  search(@Body(zod(awarenessSearchSchema)) b: AwarenessSearchQuery) {
    return this.awareness.search(b.q);
  }

  @Get('topics/:slug')
  topic(@Param('slug') slug: string) {
    return this.awareness.topic(slug);
  }

  @Get('items/:id')
  item(@Param('id', ParseUUIDPipe) id: string) {
    return this.awareness.item(id);
  }
}
