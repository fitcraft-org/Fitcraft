import { Controller, Get, Header, Query } from '@nestjs/common';
import type { ExploreSearchResult } from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { SearchService } from './search.service';

const searchQuerySchema = z.object({ q: z.string().max(80).default('') });

/**
 * `GET /search?q=`: Explore's one search (people, real stories, reels).
 * Under 2 characters answers empty groups. Never stored; the route is
 * private in the logs (no query string, no error message) and not cached.
 */
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  find(@CurrentUser() user: AuthUser, @Query(zod(searchQuerySchema)) query: z.infer<typeof searchQuerySchema>): Promise<ExploreSearchResult> {
    return this.search.search(user.id, query.q);
  }
}
