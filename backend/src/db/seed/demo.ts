/**
 * Demo community for investor previews: ten members across India with public
 * activities (real routes), photo posts, food posts, Vault sneakers, a post
 * carrying the Move 20 challenge, follows, kudos, cheers and comments, plus the
 * sample clubs (see demo-clubs.ts): sample experts, community, expert-led and
 * 40-day clubs, cohorts, sessions and Circles, and the sample YogaCraft and
 * GymCraft content (see demo-crafts.ts): teachers, courses and lessons,
 * exercises and live classes, the sample Marketplace (see demo-market.ts):
 * the FitCraft Sneakers models, Fitness Shop products and sample winners, and
 * the sample Awareness page (see demo-awareness.ts): speakers, conferences,
 * podcasts, section items, research from real sources only, and topics.
 * Every member, club, post, course, class, model, product and Awareness item
 * is marked `isDemo`, so the app labels it "Sample" and metrics leave it out.
 *
 *   pnpm db:seed --demo
 *
 * Re-running replaces the demo community and the sample clubs, which also
 * refreshes their dates.
 * Photos (posts, photo stories, profile covers) are licence-checked https
 * stock media (demo-media.ts, credited in docs/credits-demo.json), so no
 * Storage key is needed. Avatars stay initials.
 *
 * Two members get a year of history (demo-history.ts), and the sample
 * members' saved routes, food diaries, water, reel collections and the
 * investor showcase member (demo-showcase.ts) come last.
 */
import { encodePolyline } from '@fitcraft/geo';
import { localDateOf, type Sport } from '@fitcraft/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '../db.module';
import {
  activities,
  challengeEntries,
  challenges,
  circles,
  clubs,
  comments,
  conversations,
  follows,
  kudos,
  postCheers,
  posts,
  stories,
  users,
  web3Sneakers,
  web3Wallets,
} from '../schema';
import { addressFor } from '../../modules/vault/economy';
import { seedDemoAwareness } from './demo-awareness';
import { DEMO_EXPERTS, demoExpertIds, seedDemoClubs } from './demo-clubs';
import { clearDemoCrafts, DEMO_CRAFT_TEACHERS, demoCraftTeacherIds, seedDemoCrafts } from './demo-crafts';
import { seedDemoExplore } from './demo-explore';
import { DEMO_HISTORY_JOINED, seedDemoHistory } from './demo-history';
import { seedDemoMarket } from './demo-market';
import { demoPhoto } from './demo-media';
import { seedDemoShowcase } from './demo-showcase';
import { demoId, rng } from './demo-util';

interface Person {
  handle: string;
  name: string;
  bio: string;
  city: string;
  cover?: string;
}

const PEOPLE: Person[] = [
  { handle: 'ananya.runs', name: 'Ananya Iyer', bio: 'Sunrise runner · Cubbon Park regular · chasing a sub-50 10K', city: 'Bengaluru', cover: 'run-morning.jpg' },
  { handle: 'rohan.rides', name: 'Rohan Mehta', bio: 'Weekend cyclist. Marine Drive at 6 am is therapy.', city: 'Mumbai', cover: 'cycling.jpg' },
  { handle: 'meera.yoga', name: 'Meera Kulkarni', bio: 'Yoga and pranayama every morning. Small steps, every day.', city: 'Pune', cover: 'yoga.jpg' },
  { handle: 'arjun.lifts', name: 'Arjun Reddy', bio: 'Strength training, slowly. Form first.', city: 'Hyderabad', cover: 'strength.jpg' },
  { handle: 'kavya.trails', name: 'Kavya Nair', bio: 'Beach runs and trail weekends', city: 'Chennai', cover: 'run-trail.jpg' },
  { handle: 'vikram.walks', name: 'Vikram Singh', bio: '52. Walking 8,000 steps a day since my knee surgery.', city: 'Delhi', cover: 'walk.jpg' },
  { handle: 'sneha.moves', name: 'Sneha Das', bio: 'HIIT, dance and a lot of stretching', city: 'Kolkata', cover: 'stretch.jpg' },
  { handle: 'farhan.plays', name: 'Farhan Qureshi', bio: 'Badminton most evenings, football on Sundays', city: 'Lucknow' },
  { handle: 'divya.eats', name: 'Divya Menon', bio: 'Home cook. Learning to eat for energy, not for guilt.', city: 'Kochi', cover: 'meal.jpg' },
  { handle: 'karan.marathon', name: 'Karan Malhotra', bio: 'Training for my first full marathon in January', city: 'Delhi', cover: 'run-track.jpg' },
];

/** Loop centres near well-known routes. */
const PLACES: Record<string, { lat: number; lng: number; name: string }> = {
  cubbon: { lat: 12.9763, lng: 77.5929, name: 'Cubbon Park' },
  marine: { lat: 18.9432, lng: 72.8237, name: 'Marine Drive' },
  pune: { lat: 18.5314, lng: 73.8446, name: 'Kamala Nehru Park' },
  hyd: { lat: 17.4239, lng: 78.4738, name: 'Necklace Road' },
  besant: { lat: 13.0003, lng: 80.2718, name: 'Besant Nagar beach' },
  lodhi: { lat: 28.5931, lng: 77.2197, name: 'Lodhi Garden' },
  maidan: { lat: 22.5535, lng: 88.3437, name: 'the Maidan' },
  lucknow: { lat: 26.8467, lng: 80.9462, name: 'Gomti Riverfront' },
  kochi: { lat: 9.9658, lng: 76.2421, name: 'Fort Kochi' },
  nehru: { lat: 28.5856, lng: 77.2316, name: 'Nehru Park' },
};

function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** A closed, slightly irregular loop of about `km` kilometres around a place. */
function loop(place: { lat: number; lng: number }, km: number, seed: string) {
  const r = rng(seed);
  const radiusKm = km / (2 * Math.PI) / 1.05;
  const stretch = 0.7 + r() * 0.6;
  const rot = r() * Math.PI;
  const pts: { lat: number; lng: number }[] = [];
  const n = 72;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const wobble = 1 + 0.12 * Math.sin(a * 3 + r() * 0.3) + 0.05 * Math.sin(a * 7);
    const x = Math.cos(a) * radiusKm * wobble * stretch;
    const y = Math.sin(a) * radiusKm * wobble;
    const xr = x * Math.cos(rot) - y * Math.sin(rot);
    const yr = x * Math.sin(rot) + y * Math.cos(rot);
    pts.push({ lat: place.lat + yr / 111, lng: place.lng + xr / (111 * Math.cos((place.lat * Math.PI) / 180)) });
  }
  // Scale the loop about its centre so its measured length matches the stated distance.
  const length = (ps: { lat: number; lng: number }[]) => ps.slice(1).reduce((sum, q, i) => sum + haversine(ps[i]!, q), 0);
  const k = (km * 1000) / length(pts);
  const scaled = pts.map((q) => ({ lat: place.lat + (q.lat - place.lat) * k, lng: place.lng + (q.lng - place.lng) * k }));
  return { polyline: encodePolyline(scaled), distanceM: Math.round(length(scaled)) };
}

type DemoPost =
  | { who: string; hoursAgo: number; kind: 'activity'; sport: Sport; place: string; km?: number; minutes: number; title: string; body: string }
  | { who: string; hoursAgo: number; kind: 'photo'; photo: string; type: 'text' | 'progress' | 'food'; body: string }
  | { who: string; hoursAgo: number; kind: 'text'; type: 'text' | 'progress' | 'food'; body: string }
  | { who: string; hoursAgo: number; kind: 'sneaker'; cls: string; rarity: string; level: number; body: string }
  | { who: string; hoursAgo: number; kind: 'challenge'; slug: string; body: string };

const POSTS: DemoPost[] = [
  { who: 'ananya.runs', hoursAgo: 2, kind: 'activity', sport: 'run', place: 'cubbon', km: 8.4, minutes: 46, title: 'Sunday tempo in Cubbon Park', body: 'Negative splits for the first time this year. The last 2 km at 5:10 felt easy. Cubbon Park at 6 am is unbeatable.' },
  { who: 'meera.yoga', hoursAgo: 3, kind: 'photo', photo: 'yoga.jpg', type: 'progress', body: 'Day 21 of morning practice. Twenty minutes of surya namaskar and ten of anulom vilom before the house wakes up. Consistency over intensity.' },
  { who: 'rohan.rides', hoursAgo: 5, kind: 'activity', sport: 'ride', place: 'marine', km: 24.6, minutes: 58, title: 'Queen’s Necklace loops', body: 'Four loops before the traffic. Headwind on the way back, as always.' },
  { who: 'divya.eats', hoursAgo: 6, kind: 'photo', photo: 'meal.jpg', type: 'food', body: 'Lunch today: red rice, avial, sambar and a small fish fry. Logged it in under a minute with the photo scan, then fixed the rice portion myself.' },
  { who: 'karan.marathon', hoursAgo: 8, kind: 'activity', sport: 'run', place: 'nehru', km: 21.2, minutes: 118, title: 'Long run: half marathon distance', body: 'Week 9 of 16. First 21K of the block, kept it conversational. Fuelled with two dates at 10K and 16K.' },
  { who: 'vikram.walks', hoursAgo: 10, kind: 'activity', sport: 'walk', place: 'lodhi', km: 4.8, minutes: 62, title: 'Evening walk, Lodhi Garden', body: 'Six months after knee surgery and I walked 4.8 km without stopping. My physio will be pleased.' },
  { who: 'arjun.lifts', hoursAgo: 12, kind: 'photo', photo: 'strength.jpg', type: 'progress', body: 'Squat 3×5 at 80 kg, depth checked on video. Following the GymCraft beginner plan, week 6. Slow progress is still progress.' },
  { who: 'kavya.trails', hoursAgo: 14, kind: 'activity', sport: 'run', place: 'besant', km: 6.1, minutes: 36, title: 'Beach run at Bessie', body: 'Sand running is humbling. Calves are on fire. Sunrise made it worth it.' },
  { who: 'sneha.moves', hoursAgo: 18, kind: 'text', type: 'progress', body: 'Finished the TGIF Mission: 30 verified minutes of HIIT before work. +50 $ProFit, and my Trainer sneaker levelled up to 6.' },
  { who: 'farhan.plays', hoursAgo: 20, kind: 'activity', sport: 'badminton', place: 'lucknow', minutes: 75, title: 'Doubles at the club', body: 'Three games, won two. My smash is coming back.' },
  { who: 'ananya.runs', hoursAgo: 22, kind: 'sneaker', cls: 'runner', rarity: 'rare', level: 9, body: 'Projenation done: a Rare Runner after 108 seconds of Oxygen. Efficiency 24, so my morning runs just got more rewarding.' },
  { who: 'meera.yoga', hoursAgo: 26, kind: 'activity', sport: 'yoga', place: 'pune', minutes: 45, title: 'Morning flow and pranayama', body: 'Hip openers and a long savasana. Sharing the YogaCraft sequence I followed in the comments.' },
  { who: 'divya.eats', hoursAgo: 30, kind: 'text', type: 'food', body: 'Small win: hit my protein target four days this week with dal, curd and paneer. No supplements, just planning.' },
  { who: 'rohan.rides', hoursAgo: 34, kind: 'photo', photo: 'cycling.jpg', type: 'text', body: 'New cleats, same legs. Who is riding the Sea Link route this Sunday?' },
  { who: 'karan.marathon', hoursAgo: 40, kind: 'photo', photo: 'run-track.jpg', type: 'progress', body: 'Track session: 6 × 800 m at 4:05/km with 2-minute jog recovery. Coach says the January target is realistic.' },
  { who: 'vikram.walks', hoursAgo: 46, kind: 'text', type: 'progress', body: '30-day streak today. Two grace days used, zero guilt. Thank you to everyone in the 40-Day Club for the nudges.' },
  { who: 'kavya.trails', hoursAgo: 52, kind: 'sneaker', cls: 'jogger', rarity: 'epic', level: 4, body: 'Picked up an Epic Jogger on the marketplace. Saving it for the Mandala Ambition race.' },
  { who: 'arjun.lifts', hoursAgo: 58, kind: 'activity', sport: 'strength', place: 'hyd', minutes: 55, title: 'Upper body: press and rows', body: 'Overhead press finally moved. 40 kg for 5.' },
  { who: 'sneha.moves', hoursAgo: 64, kind: 'photo', photo: 'stretch.jpg', type: 'text', body: 'Rest day does not mean doing nothing. 25 minutes of mobility and my back thanks me.' },
  { who: 'farhan.plays', hoursAgo: 70, kind: 'activity', sport: 'football', place: 'lucknow', minutes: 90, title: 'Sunday 7-a-side', body: 'Two assists and a very late tackle. Legs gone.' },
  { who: 'ananya.runs', hoursAgo: 78, kind: 'photo', photo: 'group-run.jpg', type: 'text', body: 'Our Saturday run club crossed 40 people today. Everyone welcome, every pace.' },
  { who: 'meera.yoga', hoursAgo: 90, kind: 'photo', photo: 'breath.jpg', type: 'text', body: 'Box breathing before meetings: four counts in, hold four, out four, hold four. Try it today.' },
  { who: 'divya.eats', hoursAgo: 100, kind: 'activity', sport: 'walk', place: 'kochi', km: 3.6, minutes: 44, title: 'Post-dinner walk, Fort Kochi', body: 'Ten minutes after every meal is my new rule.' },
  { who: 'karan.marathon', hoursAgo: 112, kind: 'sneaker', cls: 'runner', rarity: 'legendary', level: 14, body: 'Ambition marathon prize put towards a Legendary Runner. Eight months of verified runs in one sneaker.' },
  { who: 'vikram.walks', hoursAgo: 120, kind: 'photo', photo: 'walk.jpg', type: 'text', body: 'Morning walking group, average age 58. We start at 6 and finish with chai.' },
  // New posts go last: stories point at posts by index.
  { who: 'vikram.walks', hoursAgo: 4, kind: 'challenge', slug: 'move-20', body: 'I’m in for Move 20: active on 20 of the next 30 days, 20 minutes a day counts. Rest days cost nothing. Who’s joining me?' },
];

/**
 * Demo stories. Real stories last 24 hours; demo ones stay up for a week so a
 * demo works on any day (re-run the seed to refresh their times).
 */
type DemoStory =
  | { who: string; hoursAgo: number; kind: 'photo'; photo: string; body: string }
  | { who: string; hoursAgo: number; kind: 'text'; background: string; body: string }
  | { who: string; hoursAgo: number; kind: 'activity'; postIndex: number; body: string };

const STORIES: DemoStory[] = [
  { who: 'ananya.runs', hoursAgo: 1, kind: 'photo', photo: 'run-morning.jpg', body: 'Cubbon Park, 6:10 am. Best office in the city.' },
  { who: 'ananya.runs', hoursAgo: 2, kind: 'activity', postIndex: 0, body: 'Negative splits!' },
  { who: 'meera.yoga', hoursAgo: 3, kind: 'photo', photo: 'yoga.jpg', body: 'Day 21. Breathe in, show up.' },
  { who: 'meera.yoga', hoursAgo: 4, kind: 'text', background: 'mint', body: 'Five minutes of anulom vilom before your first meeting. Try it today.' },
  { who: 'rohan.rides', hoursAgo: 5, kind: 'activity', postIndex: 2, body: 'Four loops before the traffic' },
  { who: 'karan.marathon', hoursAgo: 6, kind: 'photo', photo: 'run-track.jpg', body: 'Track Tuesday: 6 × 800 m done' },
  { who: 'divya.eats', hoursAgo: 7, kind: 'photo', photo: 'meal.jpg', body: 'Red rice, avial, sambar. Logged in 40 seconds.' },
  { who: 'vikram.walks', hoursAgo: 9, kind: 'text', background: 'sunrise', body: '30-day streak today. Two grace days used, zero guilt.' },
  { who: 'arjun.lifts', hoursAgo: 11, kind: 'photo', photo: 'strength.jpg', body: '80 kg squat, depth checked.' },
  { who: 'sneha.moves', hoursAgo: 13, kind: 'text', background: 'bloom', body: 'TGIF Mission done before 8 am. Who else?' },
  { who: 'kavya.trails', hoursAgo: 15, kind: 'activity', postIndex: 7, body: 'Sand running is humbling' },
];

const COMMENTS: string[] = [
  'Brilliant consistency! 🙌',
  'This is so motivating.',
  'Which route was this? Would love to join next time.',
  'Negative splits are the best feeling.',
  'Saving this for tomorrow morning.',
  'How long did it take you to build up to this?',
  'Respect. Keep it going!',
  'Same here, the streak keeps me honest.',
  'Great form on that one.',
  'See you at the TGIF Mission on Friday!',
];

const STATS: Record<string, [number, number]> = { common: [2, 10], uncommon: [8, 18], rare: [15, 28], epic: [25, 40], legendary: [35, 55] };

export async function seedDemoCommunity(db: Database): Promise<void> {
  const photo = (file: string | undefined) => (file ? demoPhoto(file) : null);
  const ids = Object.fromEntries(PEOPLE.map((p) => [p.handle, demoId(p.handle)]));
  const now = Date.now();

  const made = await db.transaction(async (tx) => {
    // Replace the earlier sample practice content (YogaCraft and GymCraft) first: it refers to the sample teachers.
    await clearDemoCrafts(tx);
    // Replace the earlier sample clubs: first their Circles' chats, then the clubs (cascades to
    // memberships, cohorts, enrolments with their check-ins and checkpoints, Circles and sessions).
    const sampleClubs = tx.select({ id: clubs.id }).from(clubs).where(eq(clubs.isDemo, true));
    await tx.delete(conversations).where(inArray(conversations.id, tx.select({ id: circles.conversationId }).from(circles).where(inArray(circles.clubId, sampleClubs))));
    await tx.delete(clubs).where(eq(clubs.isDemo, true));
    // Replace any earlier demo community (cascades to its posts, activities, sneakers, kudos and comments).
    await tx.delete(users).where(inArray(users.id, [...Object.values(ids), ...demoExpertIds(), ...demoCraftTeacherIds()]));
    // A real member who already holds a demo handle keeps it; the demo member gets a suffixed one.
    const demoHandles = [...PEOPLE.map((p) => p.handle), ...DEMO_EXPERTS.map((x) => x.handle), ...DEMO_CRAFT_TEACHERS.map((x) => x.handle)];
    const taken = new Set(
      (await tx.select({ handle: users.handle }).from(users).where(inArray(sql`lower(${users.handle})`, demoHandles))).map((r) => r.handle.toLowerCase()),
    );
    const handleOf = (h: string) => (taken.has(h) ? `${h}.fc` : h);

    await tx.insert(users).values(
      PEOPLE.map((p, i) => ({
        id: ids[p.handle]!,
        handle: handleOf(p.handle),
        displayName: p.name,
        bio: `${p.bio} · ${p.city}`,
        coverKey: photo(p.cover),
        isDemo: true,
        // Members with a year of history (demo-history.ts) joined earlier.
        onboardedAt: new Date(now - (DEMO_HISTORY_JOINED[p.handle] ?? 60 + i) * 86_400_000),
        createdAt: new Date(now - (DEMO_HISTORY_JOINED[p.handle] ?? 60 + i) * 86_400_000),
      })),
    );
    await tx.insert(web3Wallets).values(PEOPLE.map((p) => ({ userId: ids[p.handle]!, address: addressFor(ids[p.handle]!), starterClaimedAt: new Date(now - 30 * 86_400_000) })));

    // Everyone follows a handful of the others.
    const followRows: { followerId: string; followeeId: string }[] = [];
    PEOPLE.forEach((a, i) => {
      for (let k = 1; k <= 4; k++) followRows.push({ followerId: ids[a.handle]!, followeeId: ids[PEOPLE[(i + k * 2) % PEOPLE.length]!.handle]! });
    });
    await tx.insert(follows).values(followRows).onConflictDoNothing();

    const [m] = await tx.select({ n: sql<number>`coalesce(max(${web3Sneakers.tokenId}), 1000)::int` }).from(web3Sneakers);
    let nextToken = (m?.n ?? 1000) + 1;

    for (let i = 0; i < POSTS.length; i++) {
      const p = POSTS[i]!;
      const authorId = ids[p.who]!;
      const at = new Date(now - p.hoursAgo * 3600_000);
      const postId = demoId(`post:${i}`);
      let linkedType: string | null = null;
      let linkedId: string | null = null;
      let type: 'text' | 'progress' | 'food' | 'activity' = 'text';
      let mediaKeys: string[] = [];

      if (p.kind === 'activity') {
        const route = p.km ? loop(PLACES[p.place]!, p.km, `route:${i}`) : null;
        const moving = p.minutes * 60;
        const started = new Date(at.getTime() - (moving + 300) * 1000);
        const activityId = demoId(`activity:${i}`);
        await tx.insert(activities).values({
          id: activityId,
          ownerId: authorId,
          idempotencyKey: `demo-${i}`,
          sport: p.sport,
          source: route ? 'recorded' : 'session',
          title: p.title,
          startedAt: started,
          timeZone: 'Asia/Kolkata',
          localDate: localDateOf(started, 'Asia/Kolkata'),
          elapsedSeconds: moving + 300,
          movingSeconds: moving,
          distanceM: route?.distanceM ?? 0,
          avgSpeedMps: route ? route.distanceM / moving : null,
          kcalEstimate: Math.round(p.minutes * (p.sport === 'ride' ? 9 : p.sport === 'walk' ? 4.5 : p.sport === 'yoga' ? 3.5 : 8)),
          kcalMethod: 'met',
          visibility: 'everyone',
          polyline: route?.polyline ?? null,
          trustLevel: route ? 'gps' : 'in_app',
          createdAt: at,
        } as typeof activities.$inferInsert);
        linkedType = 'activity';
        linkedId = activityId;
        type = 'activity';
      } else if (p.kind === 'photo') {
        type = p.type;
        const url = photo(p.photo);
        if (url) mediaKeys = [url];
      } else if (p.kind === 'text') {
        type = p.type;
      } else if (p.kind === 'challenge') {
        // Links the challenge from the base seed; without it this stays a text post.
        const [c] = await tx
          .select({ id: challenges.id })
          .from(challenges)
          .where(and(eq(challenges.slug, p.slug), eq(challenges.state, 'published')));
        if (c) {
          linkedType = 'challenge';
          linkedId = c.id;
        }
      } else {
        const r = rng(`sneaker:${i}`);
        const [lo, hi] = STATS[p.rarity]!;
        const stat = () => Math.round((lo + r() * (hi - lo)) * 10) / 10;
        const sneakerId = demoId(`sneaker:${i}`);
        await tx.insert(web3Sneakers).values({
          id: sneakerId,
          tokenId: nextToken++,
          ownerId: authorId,
          sneakerClass: p.cls,
          rarity: p.rarity,
          level: p.level,
          efficiency: stat(),
          luck: stat(),
          comfort: stat(),
          resilience: stat(),
          durability: 70 + Math.round(r() * 30),
          equipped: true,
          seed: Math.floor(r() * 2_000_000_000),
          createdAt: at,
        });
        linkedType = 'sneaker';
        linkedId = sneakerId;
        type = 'progress';
      }

      await tx.insert(posts).values({ id: postId, authorId, type, body: p.body, mediaKeys, visibility: 'everyone', linkedType, linkedId, isDemo: true, createdAt: at });

      // Kudos and comments from other demo members.
      const r = rng(`social:${i}`);
      const others = PEOPLE.filter((x) => x.handle !== p.who);
      const kudosBy = others.filter(() => r() < 0.55);
      if (kudosBy.length) await tx.insert(kudos).values(kudosBy.map((x) => ({ postId, userId: ids[x.handle]! }))).onConflictDoNothing();
      const commenters = others.filter(() => r() < 0.22).slice(0, 3);
      for (let c = 0; c < commenters.length; c++) {
        await tx.insert(comments).values({
          postId,
          authorId: ids[commenters[c]!.handle]!,
          body: COMMENTS[Math.floor(r() * COMMENTS.length)]!,
          createdAt: new Date(at.getTime() + (c + 1) * 17 * 60_000),
        });
      }
      // Cheers draw from their own generator so the kudos and comments above stay as they were.
      const rc = rng(`cheer:${i}`);
      const cheersBy = others.filter(() => rc() < 0.35);
      if (cheersBy.length) await tx.insert(postCheers).values(cheersBy.map((x) => ({ postId, userId: ids[x.handle]! }))).onConflictDoNothing();
      await tx
        .update(posts)
        .set({ kudosCount: kudosBy.length, cheerCount: cheersBy.length, commentCount: commenters.length })
        .where(sql`${posts.id} = ${postId}`);

      // The author is in the challenge; a few others took it from this post.
      if (linkedType === 'challenge' && linkedId) {
        const challengeId = linkedId;
        const rt = rng(`taken:${i}`);
        const takers = others.filter(() => rt() < 0.4);
        await tx
          .insert(challengeEntries)
          .values([
            { challengeId, userId: authorId, joinedAt: new Date(at.getTime() - 3600_000) },
            ...takers.map((x, k) => ({ challengeId, userId: ids[x.handle]!, sourcePostId: postId, joinedAt: new Date(at.getTime() + (k + 1) * 23 * 60_000) })),
          ])
          .onConflictDoNothing();
      }
    }

    for (const [i, st] of STORIES.entries()) {
      const at = new Date(now - st.hoursAgo * 3600_000);
      const activityId = st.kind === 'activity' ? demoId(`activity:${st.postIndex}`) : null;
      const url = st.kind === 'photo' ? photo(st.photo) : null;
      await tx.insert(stories).values({
        id: demoId(`story:${i}`),
        authorId: ids[st.who]!,
        kind: st.kind === 'photo' && !url ? 'text' : st.kind,
        mediaKey: url,
        body: st.body,
        background: st.kind === 'text' ? st.background : st.kind === 'photo' && !url ? 'dusk' : null,
        activityId,
        visibility: 'everyone',
        isDemo: true,
        createdAt: at,
        expiresAt: new Date(now + 7 * 86_400_000),
      });
    }

    const names = Object.fromEntries(PEOPLE.map((p) => [p.handle, p.name]));
    const clubsMade = await seedDemoClubs(tx, { ids, names, handleOf }, now);
    // YogaCraft and GymCraft (the Activity page), after the club experts, who teach a course each.
    const craftsMade = await seedDemoCrafts(tx, { handleOf }, now);
    // The Marketplace, last: its sample winners are the demo members and their activities.
    const marketMade = await seedDemoMarket(tx, { ids }, now);
    // Awareness: content only (its plans name the sample 40-Day Transformation club by slug).
    const awarenessMade = await seedDemoAwareness(tx, now);
    // A year of history for two members, after the Marketplace (its "this week" earnings stay on the recent
    // sample activities) and before Explore (the stories' milestones are worked out from these rows).
    await seedDemoHistory(tx, { ids }, now);
    // Explore: sample reels and real stories built from everything above (see demo-explore.ts).
    await seedDemoExplore(tx, { ids }, now);
    // Last: saved routes, food diaries, water, reel collections and the showcase member's Vault (see demo-showcase.ts).
    await seedDemoShowcase(tx, { ids }, now);
    return { clubsMade, craftsMade, marketMade, awarenessMade };
  });
  const { clubsMade, craftsMade, marketMade, awarenessMade } = made;
  const photoCount = new Set([...POSTS.flatMap((p) => (p.kind === 'photo' ? [p.photo] : [])), ...STORIES.flatMap((s) => (s.kind === 'photo' ? [s.photo] : [])), ...PEOPLE.flatMap((p) => (p.cover ? [p.cover] : []))].filter((f) => demoPhoto(f))).size;
  console.log(`Demo community: ${PEOPLE.length} members, ${POSTS.length} posts, ${STORIES.length} stories, ${photoCount} photos.`);
  if (clubsMade) console.log(`Sample clubs: ${clubsMade.clubs} clubs, ${clubsMade.sessions} sessions, ${clubsMade.circles} Circles, ${DEMO_EXPERTS.length} sample experts.`);
  console.log(
    `Sample practice: ${craftsMade.courses} courses, ${craftsMade.lessons} lessons, ${craftsMade.exercises} exercises, ${craftsMade.series} class series, ${craftsMade.classes} classes, ${craftsMade.teachers} sample teachers.`,
  );
  console.log(
    `Sample Marketplace: ${marketMade.models} sneaker models, ${marketMade.products} shop products; sample winners: ${marketMade.winners.marathon} marathon, ${marketMade.winners.challenge} challenge, ${marketMade.winners.earners} earners.`,
  );
  console.log(
    `Sample Awareness: ${awarenessMade.items} items, ${awarenessMade.research} research cards (real sources only), ${awarenessMade.topics} topics, ${awarenessMade.speakers} sample speakers.`,
  );
}
