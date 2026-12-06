import type { CircleSummary, ClubCard, ClubOrganiser, ExpertSession } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { Bar, HAIRLINE, INK, IconWell, LABEL, META, ink, type MarkTone } from '@/components/challenges/Parts';
import { CardChip } from '@/components/frost/CardParts';
import { ACCENT } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { SoftWell } from '@/components/frost/Soft';
import { Icon, type IconName } from '@/components/Icon';
import { Avatar, Text } from '@/components/ui';

import { ACCESS_TEXT, KIND_LOOK, sessionCountdown, whenText } from './look';

/**
 * Clubs building blocks. Related rows sit straight on the page as an open
 * list with hairlines between them; text stays white and grey, and colour
 * stays on glyphs and progress. Rows never carry more than three lines.
 */

export const clubStyles = StyleSheet.create({
  /** A short label in sentence case, a few words only ("Notes due"). */
  label: LABEL,
  /** A quiet meta line in sentence case: statuses, counts, places. */
  meta: META,
  /** The label above a form field or a choice, in sentence case. */
  field: { fontFamily: font.family.medium, fontSize: 14, lineHeight: 19, color: INK.body },
  title: { fontFamily: font.family.semibold, fontSize: 16, lineHeight: 21, color: INK.hi },
  body: { fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.muted },
  small: { fontFamily: font.family.regular, fontSize: 13, lineHeight: 18, color: '#8B97A8' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 12 },
  rule: { borderTopWidth: 1, borderTopColor: HAIRLINE },
  note: { paddingHorizontal: 2, fontFamily: font.family.regular, fontSize: 13, lineHeight: 19, color: '#8B97A8' },
});

/** A titled group: a section title, then its rows as an open list on the page. */
export function Group({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      {title ? <SectionLabel title={title} right={right} style={{ marginHorizontal: 2 }} /> : null}
      <View>{children}</View>
    </View>
  );
}

/** A small neutral pill: Sample, Live, Soon. */
export function Tag({ label }: { label: string }) {
  return (
    <View style={styles.tag}>
      <Text style={styles.tagText}>{label}</Text>
    </View>
  );
}

/** "12 of 20" with a thin line. */
export function SizeMeter({ count, capacity }: { count: number; capacity: number }) {
  return (
    <View style={{ gap: 6 }} accessible accessibilityLabel={`${count} of ${capacity} members`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={clubStyles.small}>Members</Text>
        <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 18, color: INK.hi, fontVariant: ['tabular-nums'] }}>
          {count} <Text style={{ fontFamily: font.family.meta, fontSize: 13, color: INK.muted }}>of {capacity}</Text>
        </Text>
      </View>
      <Bar share={count / Math.max(1, capacity)} tone="social" height={6} />
    </View>
  );
}

/** Who runs it: their photo, name, title and the verified mark. */
export function OrganiserLine({ organiser, size = 34 }: { organiser: ClubOrganiser; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessible accessibilityLabel={`Run by ${organiser.user.displayName}, ${organiser.title}${organiser.verified ? ', verified' : ''}`}>
      <Avatar name={organiser.user.displayName} url={organiser.user.avatarUrl} size={size} />
      <View style={{ flex: 1, gap: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: font.family.semibold, fontSize: 15, lineHeight: 20, color: INK.hi }}>
            {organiser.user.displayName}
          </Text>
          {organiser.verified ? <Icon name="userCheck" size={14} color={ACCENT.ink} /> : null}
        </View>
        <Text numberOfLines={1} style={clubStyles.small}>
          {organiser.kind === 'fitcraft' ? 'Official FitCraft club' : organiser.title}
        </Text>
      </View>
    </View>
  );
}

/** A club in a list: name, goal, organiser or expert, and free or premium (slide 2). */
export function ClubRow({ club, first, status }: { club: ClubCard; first?: boolean; status?: string }) {
  const router = useRouter();
  const look = KIND_LOOK[club.kind];
  const who = club.organiser.kind === 'fitcraft' ? 'FitCraft' : club.organiser.user.displayName;
  const line = `${club.sample && !status ? 'Sample · ' : ''}${status ?? `${who}${club.city ? ` · ${club.city}` : ''}`}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${club.name}. ${look.label}. ${club.goal}. ${line}. ${club.isPreview ? 'Opens soon' : ACCESS_TEXT[club.access]}`}
      onPress={() => router.push({ pathname: '/clubs/[slug]', params: { slug: club.slug } })}
      style={({ pressed }) => [clubStyles.row, first ? null : clubStyles.rule, { opacity: pressed ? 0.7 : 1 }]}
    >
      <IconWell icon={look.icon} tone={look.tone} size={46} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={clubStyles.title}>
          {club.name}
        </Text>
        {status ? (
          // In My Clubs you know the club: one line says where you stand, in full.
          <Text numberOfLines={2} style={[clubStyles.body, { fontSize: 14, lineHeight: 19 }]}>
            {status}
          </Text>
        ) : (
          <>
            <Text numberOfLines={2} style={[clubStyles.body, { fontSize: 14, lineHeight: 19 }]}>
              {club.goal}
            </Text>
            <Text numberOfLines={1} style={clubStyles.small}>
              {line}
            </Text>
          </>
        )}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text style={clubStyles.meta}>{club.isPreview ? 'Soon' : club.access === 'free' ? 'Free' : 'Premium'}</Text>
        <Icon name="chevronRight" size={16} color={INK.subtle} />
      </View>
    </Pressable>
  );
}

/** An expert session: topic, expert, date and time in your zone, and who has access (slide 2). */
export function SessionRow({ session, timeZone, now, first }: { session: ExpertSession; timeZone: string; now: number; first?: boolean }) {
  const router = useRouter();
  const live = session.state === 'live' || session.state === 'open';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${session.topic} with ${session.expert.displayName}. ${whenText(session.startsAt, timeZone, now)}. ${session.accessLine}. ${sessionCountdown(session, now)}`}
      onPress={() => router.push({ pathname: '/clubs/session/[id]', params: { id: session.id } })}
      style={({ pressed }) => [clubStyles.row, first ? null : clubStyles.rule, { opacity: pressed ? 0.7 : 1 }]}
    >
      <IconWell icon="live" tone={live ? 'move' : 'neutral'} size={46} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={clubStyles.title}>
          {session.topic}
        </Text>
        <Text numberOfLines={1} style={[clubStyles.body, { fontSize: 14, lineHeight: 19 }]}>
          {session.expert.displayName} · {whenText(session.startsAt, timeZone, now)}
        </Text>
        <Text numberOfLines={1} style={clubStyles.small}>
          {session.accessLine}
          {session.eligible ? '' : ' · not open to you yet'}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        {live ? (
          <CardChip label={session.state === 'live' ? 'Live' : 'Soon'} icon={session.state === 'live' ? 'live' : 'clock'} tone="move" />
        ) : session.reminded ? (
          <Icon name="bell" size={15} color={INK.muted} />
        ) : (
          <Text style={clubStyles.meta}>{sessionCountdown(session, now).replace('In ', '')}</Text>
        )}
        <Icon name="chevronRight" size={16} color={INK.subtle} />
      </View>
    </Pressable>
  );
}

/** Where you stand in a Circle, in a word. `lit` statuses read a shade brighter. */
const CIRCLE_STATUS: Record<CircleSummary['myStatus'], { text: string; lit: boolean }> = {
  organiser: { text: 'Organiser', lit: true },
  member: { text: 'Open', lit: true },
  pending: { text: 'Pending', lit: true },
  declined: { text: 'Private', lit: false },
  none: { text: '', lit: false },
};

/**
 * A Circle: name, size, and where you stand. With a ready `status` line (My
 * Clubs), the status reads once on the second line and the size sits right.
 */
export function CircleRow({ circle, first, status, showClub }: { circle: CircleSummary; first?: boolean; status?: string; showClub?: boolean }) {
  const router = useRouter();
  const mine = CIRCLE_STATUS[circle.myStatus];
  const lit = !!circle.pendingRequests || mine.lit;
  const right = status ? `${circle.memberCount}/${circle.capacity}` : circle.pendingRequests ? `${circle.pendingRequests} to review` : circle.myStatus === 'none' && circle.isFull ? 'Full' : mine.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${circle.name}. ${circle.memberCount} of ${circle.capacity} members. ${status ?? right}`}
      onPress={() => router.push({ pathname: '/clubs/circle/[id]', params: { id: circle.id } })}
      style={({ pressed }) => [clubStyles.row, first ? null : clubStyles.rule, { opacity: pressed ? 0.7 : 1 }]}
    >
      <IconWell icon="handshake" tone={circle.myStatus === 'member' || circle.myStatus === 'organiser' ? 'social' : 'neutral'} size={46} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={clubStyles.title}>
          {circle.name}
        </Text>
        <Text numberOfLines={status ? 1 : 2} style={[clubStyles.body, { fontSize: 14, lineHeight: 19 }, status && lit ? { color: INK.body } : null]}>
          {status ?? circle.purpose}
        </Text>
        <Text numberOfLines={1} style={clubStyles.small}>
          {circle.sample ? 'Sample · ' : ''}
          {showClub ? circle.club.name : `${circle.memberCount} of ${circle.capacity} · invite only`}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        {right ? <Text style={[clubStyles.meta, { fontVariant: ['tabular-nums'] }, !status && lit ? { color: INK.body } : null]}>{right}</Text> : null}
        <Icon name="chevronRight" size={16} color={INK.subtle} />
      </View>
    </Pressable>
  );
}

/** Numbered steps: "How to join". */
export function Steps({ steps }: { steps: string[] }) {
  return (
    <View style={{ gap: 14 }}>
      {steps.map((s, i) => (
        <View key={s} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          <SoftWell radius={12} style={styles.step}>
            <Text style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.body }}>{i + 1}</Text>
          </SoftWell>
          <Text style={[clubStyles.body, { flex: 1, color: INK.body }]}>{s}</Text>
        </View>
      ))}
    </View>
  );
}

/** A bulleted line with a small glyph: quiet grey, or in a tone when the list belongs to something with one. */
export function Bullet({ icon = 'check', text, tone }: { icon?: IconName; text: string; tone?: MarkTone }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <View style={{ paddingTop: 3 }}>
        <Icon name={icon} size={16} color={tone ? ink(tone) : INK.muted} />
      </View>
      <Text style={[clubStyles.body, { flex: 1, color: INK.body }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { height: 24, paddingHorizontal: 9, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.04)', alignItems: 'center', justifyContent: 'center' },
  tagText: { fontFamily: font.family.medium, fontSize: 13, lineHeight: 17, color: '#A9B6C6' },
  step: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', marginTop: -1 },
});
