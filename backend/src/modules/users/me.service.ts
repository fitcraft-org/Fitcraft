import { Injectable } from '@nestjs/common';
import {
  CONSENT_PURPOSES,
  DETAIL_LEVELS,
  type BodyMetricsInput,
  type ConsentUpdateInput,
  type DemoTools,
  type Me,
  type OnboardingInput,
  type PremiumState,
  type UpdateProfileInput,
} from '@fitcraft/shared';
import { and, desc, eq, ne, sql, type SQL } from 'drizzle-orm';
import { conflict, notFound } from '../../common/errors';
import { assertOwnMediaKey } from '../../common/media';
import { mediaUrl } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { consents, experts, healthProfiles, privacyZones, users, weightLogs } from '../../db/schema';
import { localDateOf } from '@fitcraft/shared';
import { premiumStateOf } from '../clubs/access';
import { normalizeMessaging } from '../messaging/rules';
import { normalizeDomains } from '../intelligence/pulse';
import { normalizePrivacy } from './privacy';

@Injectable()
export class MeService {
  constructor(@InjectDb() private readonly db: Database) {}

  async get(userId: string): Promise<Me> {
    const [row] = await this.db
      .select({ user: users, health: healthProfiles, verifiedAt: experts.verifiedAt })
      .from(users)
      .leftJoin(healthProfiles, eq(healthProfiles.userId, users.id))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(eq(users.id, userId));
    if (!row) throw notFound('Account');

    const consentRows = await this.db
      .selectDistinctOn([consents.purpose], {
        purpose: consents.purpose,
        granted: consents.granted,
        version: consents.version,
        createdAt: consents.createdAt,
      })
      .from(consents)
      .where(eq(consents.userId, userId))
      .orderBy(consents.purpose, desc(consents.createdAt));

    const [weight] = await this.db
      .select({ weightKg: weightLogs.weightKg })
      .from(weightLogs)
      .where(eq(weightLogs.ownerId, userId))
      .orderBy(desc(weightLogs.localDate))
      .limit(1);

    const { user, health } = row;
    return {
      id: user.id,
      handle: user.handle,
      displayName: user.displayName,
      avatarUrl: mediaUrl(user.avatarKey),
      isVerifiedExpert: row.verifiedAt != null,
      bio: user.bio,
      coverUrl: mediaUrl(user.coverKey),
      role: user.role,
      timeZone: user.timeZone,
      units: user.units,
      isPrivate: user.isPrivate,
      shareLive: user.shareLive,
      isDemo: user.isDemo,
      onboarded: user.onboardedAt != null,
      health: {
        goal: health?.goal ?? null,
        experience: health?.experience ?? null,
        movementPrefs: (health?.movementPrefs ?? []) as Me['health']['movementPrefs'],
        minutesPerDay: health?.minutesPerDay ?? null,
        dietPref: health?.dietPref ?? null,
        birthYear: health?.birthYear ?? null,
        sex: health?.sex ?? null,
        heightCm: health?.heightCm ?? null,
        maxHeartRate: health?.maxHeartRate ?? null,
        weightKg: weight?.weightKg ?? null,
      },
      consents: Object.fromEntries(
        CONSENT_PURPOSES.map((p) => {
          const c = consentRows.find((r) => r.purpose === p);
          return [p, c ? { granted: c.granted, version: c.version, at: c.createdAt.toISOString() } : undefined];
        }),
      ),
      intelligence: { domains: normalizeDomains(user.intelDomains) },
      premium: premiumStateOf(user.premiumSince),
      demo: { expertView: user.demoExpertView },
      profilePrivacy: normalizePrivacy(user.profilePrivacy),
      detailLevel: user.detailLevel && (DETAIL_LEVELS as readonly string[]).includes(user.detailLevel) ? user.detailLevel : null,
      messaging: normalizeMessaging(user),
    };
  }

  async isHandleAvailable(handle: string, userId: string): Promise<boolean> {
    const [taken] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(sql`lower(${users.handle}) = lower(${handle})`, ne(users.id, userId)))
      .limit(1);
    return !taken;
  }

  async onboard(userId: string, input: OnboardingInput): Promise<Me> {
    if (!(await this.isHandleAvailable(input.handle, userId))) {
      throw conflict('handle_taken', 'That handle is taken. Try another.');
    }
    await this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          displayName: input.displayName,
          handle: input.handle,
          timeZone: input.timeZone,
          units: input.units,
          onboardedAt: sql`coalesce(${users.onboardedAt}, now())`,
        })
        .where(eq(users.id, userId));
      const health = {
        goal: input.goal,
        experience: input.experience,
        movementPrefs: input.movementPrefs,
        minutesPerDay: input.minutesPerDay,
        dietPref: input.dietPref,
        birthYear: input.birthYear,
      };
      await tx
        .insert(healthProfiles)
        .values({ userId, ...health })
        .onConflictDoUpdate({ target: healthProfiles.userId, set: health });
    });
    return this.get(userId);
  }

  async update(userId: string, input: UpdateProfileInput): Promise<Me> {
    // Photos are uploaded straight to Storage by the app; only keys in the member's own folder are accepted.
    if (input.avatarKey != null) assertOwnMediaKey(userId, input.avatarKey);
    if (input.coverKey != null) assertOwnMediaKey(userId, input.coverKey);
    const { profilePrivacy, messaging, ...rest } = input;
    const set: Partial<Omit<typeof users.$inferInsert, 'profilePrivacy'>> & { profilePrivacy?: SQL } = { ...rest };
    // Chat settings are partial too: only the fields sent change.
    if (messaging?.audience !== undefined) set.dmAudience = messaging.audience;
    if (messaging?.readReceipts !== undefined) set.readReceipts = messaging.readReceipts;
    if (messaging?.previews !== undefined) set.messagePreviews = messaging.previews;
    // A partial privacy change is merged into the stored object (jsonb `||`), so other sections keep their setting.
    if (profilePrivacy && Object.keys(profilePrivacy).length) {
      set.profilePrivacy = sql`${users.profilePrivacy} || ${JSON.stringify(profilePrivacy)}::jsonb`;
    }
    if (Object.keys(set).length) await this.db.update(users).set(set).where(eq(users.id, userId));
    return this.get(userId);
  }

  async setBodyMetrics(userId: string, input: BodyMetricsInput): Promise<Me> {
    const { weightKg, ...profile } = input;
    await this.db.transaction(async (tx) => {
      if (Object.keys(profile).length) {
        await tx
          .insert(healthProfiles)
          .values({ userId, ...profile })
          .onConflictDoUpdate({ target: healthProfiles.userId, set: profile });
      }
      if (weightKg != null) {
        const [u] = await tx.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId));
        const localDate = localDateOf(new Date(), u?.tz ?? 'Asia/Kolkata');
        await tx
          .insert(weightLogs)
          .values({ ownerId: userId, localDate, weightKg })
          .onConflictDoUpdate({ target: [weightLogs.ownerId, weightLogs.localDate], set: { weightKg } });
      }
    });
    return this.get(userId);
  }

  /**
   * Premium is a demo switch: no payment is ever taken. Switching it on keeps
   * the first time it was switched on; switching it off never removes an
   * existing enrolment.
   */
  async setPremium(userId: string, active: boolean): Promise<PremiumState> {
    const [row] = await this.db
      .update(users)
      .set({ premiumSince: active ? sql`coalesce(${users.premiumSince}, now())` : null })
      .where(eq(users.id, userId))
      .returning({ premiumSince: users.premiumSince });
    if (!row) throw notFound('Account');
    return premiumStateOf(row.premiumSince);
  }

  /** Demo tools (sample clubs only): Expert view shows sample members only, never a real member's data. */
  async setDemoTools(userId: string, expertView: boolean): Promise<DemoTools> {
    const [row] = await this.db.update(users).set({ demoExpertView: expertView }).where(eq(users.id, userId)).returning({ expertView: users.demoExpertView });
    if (!row) throw notFound('Account');
    return { expertView: row.expertView };
  }

  async setConsent(userId: string, input: ConsentUpdateInput): Promise<Me> {
    await this.db.insert(consents).values({ userId, ...input });
    return this.get(userId);
  }

  /** Soft-deletes now (the account stops working immediately); a purge job removes data after 30 days. */
  async requestDeletion(userId: string): Promise<{ scheduledFor: string }> {
    await this.db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, userId));
    return { scheduledFor: new Date(Date.now() + 30 * 86_400_000).toISOString() };
  }

  listPrivacyZones(userId: string) {
    return this.db
      .select({ id: privacyZones.id, label: privacyZones.label, lat: privacyZones.lat, lng: privacyZones.lng, radiusM: privacyZones.radiusM })
      .from(privacyZones)
      .where(eq(privacyZones.ownerId, userId));
  }

  async addPrivacyZone(userId: string, z: { label: string; lat: number; lng: number; radiusM: number }) {
    const [row] = await this.db
      .insert(privacyZones)
      .values({ ownerId: userId, ...z })
      .returning({ id: privacyZones.id, label: privacyZones.label, lat: privacyZones.lat, lng: privacyZones.lng, radiusM: privacyZones.radiusM });
    return row;
  }

  async deletePrivacyZone(userId: string, id: string) {
    const res = await this.db
      .delete(privacyZones)
      .where(and(eq(privacyZones.id, id), eq(privacyZones.ownerId, userId)))
      .returning({ id: privacyZones.id });
    if (!res.length) throw notFound('Privacy zone');
  }
}
