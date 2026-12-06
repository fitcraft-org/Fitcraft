import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './common/auth';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { VisibilityService } from './common/visibility';
import { env } from './config/env';
import { DbModule } from './db/db.module';
import { ActivitiesController } from './modules/activities/activities.controller';
import { ActivitiesService } from './modules/activities/activities.service';
import { AdminController } from './modules/admin/admin.controller';
import { AdminService } from './modules/admin/admin.service';
import { AiController } from './modules/ai/ai.controller';
import { AwarenessController } from './modules/awareness/awareness.controller';
import { AwarenessService } from './modules/awareness/awareness.service';
import { AiService } from './modules/ai/ai.service';
import { CompanionToolsService } from './modules/ai/companion-tools';
import { MealPhotoService } from './modules/ai/meal-photo.service';
import { FoodMatcher } from './modules/food/match';
import { AI_PROVIDER, createProvider } from './modules/ai/provider';
import { ChallengesController } from './modules/challenges/challenges.controller';
import { MarathonsController } from './modules/challenges/marathons.controller';
import { PersonalChallengesService } from './modules/challenges/personal.service';
import { WinsService } from './modules/challenges/wins.service';
import { ClubContext } from './modules/clubs/access';
import { CatalogService } from './modules/clubs/catalog.service';
import { ChallengesService } from './modules/clubs/challenges.service';
import { CheckpointsService } from './modules/clubs/checkpoints.service';
import { CirclesController } from './modules/clubs/circles.controller';
import { CirclesService } from './modules/clubs/circles.service';
import { ClubSessionsService } from './modules/clubs/club-sessions.service';
import { ClubsController } from './modules/clubs/clubs.controller';
import { ClubsService } from './modules/clubs/clubs.service';
import { ExpertController } from './modules/clubs/expert.controller';
import { ExpertReviewService } from './modules/clubs/expert.service';
import { ClubNotifier } from './modules/clubs/notify.service';
import { ProgressService } from './modules/clubs/progress.service';
import { CraftContext } from './modules/crafts/context';
import { CoursesService } from './modules/crafts/courses.service';
import { CraftsController } from './modules/crafts/crafts.controller';
import { CraftsService } from './modules/crafts/crafts.service';
import { ExercisesService } from './modules/crafts/exercises.service';
import { LiveClassesService } from './modules/crafts/live-classes.service';
import { RoutinesService } from './modules/crafts/routines.service';
import { ExpertsController } from './modules/experts/experts.controller';
import { ExpertsService } from './modules/experts/experts.service';
import { FoodController } from './modules/food/food.controller';
import { FoodService } from './modules/food/food.service';
import { GoalsController } from './modules/goals/goals.controller';
import { GoalsService } from './modules/goals/goals.service';
import { JourneyController } from './modules/journey/journey.controller';
import { JourneyService } from './modules/journey/journey.service';
import { ContentCheckService } from './modules/ai/content-check';
import { LifeStoriesAdminController, LifeStoriesController, LifeStoryUpdatesAdminController } from './modules/life-stories/life-stories.controller';
import { LifeStoriesService } from './modules/life-stories/life-stories.service';
import { MarketController } from './modules/market/market.controller';
import { MarketService } from './modules/market/market.service';
import { ShopService } from './modules/market/shop.service';
import { WinnersService } from './modules/market/winners.service';
import { ChatEvents } from './modules/messaging/chat-events.service';
import { ChatPush } from './modules/messaging/chat-push.service';
import { ConversationsController } from './modules/messaging/conversations.controller';
import { ConversationsService } from './modules/messaging/conversations.service';
import { CHAT_HUB, InProcessChatHub } from './modules/messaging/hub';
import { MessagesService } from './modules/messaging/messages.service';
import { MessagingStore } from './modules/messaging/messaging.store';
import { SharesService } from './modules/messaging/shares.service';
import { ChatStreamController } from './modules/messaging/stream.controller';
import { MyProgressModule } from './modules/progress/progress.module';
import { PublicController } from './modules/public/public.controller';
import { ReelCollectionsController, ReelsAdminController, ReelsController } from './modules/reels/reels.controller';
import { ReelsService } from './modules/reels/reels.service';
import { RoutesController } from './modules/routes/routes.controller';
import { RoutesService } from './modules/routes/routes.service';
import { MAPS_FETCH } from './modules/routes/routing';
import { JobsController } from './modules/recaps/jobs.controller';
import { RecapsController } from './modules/recaps/recaps.controller';
import { RecapsService } from './modules/recaps/recaps.service';
import { WeeklyRecapJob } from './modules/recaps/weekly-recap.job';
import { WeeklySummaryService } from './modules/recaps/weekly-summary.service';
import { SearchController } from './modules/search/search.controller';
import { SearchService } from './modules/search/search.service';
import { SessionsController } from './modules/sessions/sessions.controller';
import { SessionsService } from './modules/sessions/sessions.service';
import { NotificationsService } from './modules/social/notifications.service';
import { PostsService } from './modules/social/posts.service';
import { SocialController } from './modules/social/social.controller';
import { IntelligenceController } from './modules/intelligence/intelligence.controller';
import { IntelligenceService } from './modules/intelligence/intelligence.service';
import { SleepController } from './modules/sleep/sleep.controller';
import { SleepService } from './modules/sleep/sleep.service';
import { InsightsService } from './modules/users/insights.service';
import { MeController } from './modules/users/me.controller';
import { MeService } from './modules/users/me.service';
import { MomentsService } from './modules/users/moments.service';
import { PeopleController } from './modules/users/people.controller';
import { PeopleService } from './modules/users/people.service';
import { UsersController } from './modules/users/users.controller';
import { UsersService } from './modules/users/users.service';

import { LiveController } from './modules/live/live.controller';
import { LiveService } from './modules/live/live.service';
import { PactsController } from './modules/pacts/pacts.controller';
import { PactsService } from './modules/pacts/pacts.service';
import { StoriesController } from './modules/stories/stories.controller';
import { StoriesService } from './modules/stories/stories.service';
import { VaultController } from './modules/vault/vault.controller';
import { VaultService } from './modules/vault/vault.service';

@Module({
  imports: [DbModule, MyProgressModule],
  controllers: [
    PublicController,
    MeController,
    JourneyController,
    UsersController,
    PeopleController,
    ActivitiesController,
    SessionsController,
    SocialController,
    FoodController,
    ClubsController,
    ExpertsController,
    AiController,
    AdminController,
    PactsController,
    LiveController,
    VaultController,
    StoriesController,
    GoalsController,
    RecapsController,
    JobsController,
    ConversationsController,
    ChatStreamController,
    SleepController,
    IntelligenceController,
    ChallengesController,
    MarathonsController,
    CirclesController,
    ExpertController,
    CraftsController,
    MarketController,
    AwarenessController,
    ReelsController,
    ReelCollectionsController,
    ReelsAdminController,
    LifeStoriesController,
    LifeStoriesAdminController,
    LifeStoryUpdatesAdminController,
    SearchController,
    RoutesController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: AI_PROVIDER, useFactory: () => createProvider(env().AI_PROVIDER) },
    ContentCheckService,
    VisibilityService,
    MeService,
    UsersService,
    InsightsService,
    PeopleService,
    JourneyService,
    ProgressService,
    ActivitiesService,
    SessionsService,
    PostsService,
    NotificationsService,
    FoodService,
    PactsService,
    VaultService,
    StoriesService,
    LiveService,
    ClubsService,
    ChallengesService,
    ExpertsService,
    CompanionToolsService,
    AiService,
    // Precise meal photos: matching against the food database, portions, questions, leftovers.
    FoodMatcher,
    MealPhotoService,
    AdminService,
    GoalsService,
    WeeklySummaryService,
    RecapsService,
    WeeklyRecapJob,
    // Share tab (messaging). Realtime runs in this process; see modules/messaging/hub.ts.
    { provide: CHAT_HUB, useFactory: () => new InProcessChatHub() },
    MessagingStore,
    ChatEvents,
    ChatPush,
    SharesService,
    ConversationsService,
    MessagesService,
    // FitCraft Intelligence (Pulse, plan, permissions), sleep logs and My Moments.
    SleepService,
    IntelligenceService,
    MomentsService,
    // Challenges: personalised challenges and My Wins (marathons stay in the Vault's ledger).
    WinsService,
    PersonalChallengesService,
    // Clubs (FitCraft 2.0): membership, programs and checkpoints, Circles, expert sessions and review.
    ClubContext,
    ClubNotifier,
    ClubSessionsService,
    CirclesService,
    CheckpointsService,
    ExpertReviewService,
    CatalogService,
    // The Activity page (YogaCraft and GymCraft): courses and lessons, live classes, exercises and saved routines.
    CraftContext,
    ExercisesService,
    CoursesService,
    LiveClassesService,
    RoutinesService,
    CraftsService,
    // The Marketplace (FitCraft Demo Chain): the sneaker collection, members' listings, Buy $FTC, Winners & Earners and the Fitness Shop.
    MarketService,
    ShopService,
    WinnersService,
    // Awareness (Home → fourth dot): curated health knowledge. Content only; searches are never stored or logged.
    AwarenessService,
    // Explore: reels (posts with a video), real stories (`LifeStory`) and one search. Searches are never stored or logged.
    ReelsService,
    LifeStoriesService,
    SearchService,
    // Maps in Record: saved routes, the route planner (Valhalla proxy) and the personal heatmap.
    // Outbound calls (routing, terrain tiles) are off in tests.
    { provide: MAPS_FETCH, useFactory: () => (env().NODE_ENV === 'test' ? null : fetch) },
    RoutesService,
  ],
})
export class AppModule {}
