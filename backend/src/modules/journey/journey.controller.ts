import { Controller, Get } from '@nestjs/common';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { JourneyService } from './journey.service';

@Controller('me/journey')
export class JourneyController {
  constructor(private readonly journey: JourneyService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.journey.get(user.id);
  }
}
