import Constants from 'expo-constants';
import { useRouter, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';

import { colors, font } from '@fitcraft/ui-tokens';

import { CardWell } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, GlassCard, NeuButton, NeuSegment, type Tone } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { Avatar, Enter, InlineMessage, Text } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { isStaff, useReviewCounts } from '@/features/admin/queries';
import { useSetDemoTools, useSetPremium } from '@/features/clubs/queries';
import { setExplorePref, useExplorePrefs } from '@/features/explore/prefs';
import { useMeData, useUpdateProfile } from '@/features/me/queries';
import { setDetailLevel, useDetailLevel } from '@/features/profile/detail';
import { enablePush, pushAllowed } from '@/features/push/register';
import { useBlocks, useFollowRequests } from '@/features/social/network';
import { flattenPages } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';

const INK = { hi: '#F4F8FC', muted: '#A9B6C6', subtle: '#7D8A9C', danger: colors.dark.danger };

/**
 * An icon set into a small well, so rows read as one family. A group can take
 * a tone by what it is about: blue for your account, sky for people and who
 * sees you, sage for Premium. The words beside it stay neutral.
 */
function RowIcon({ name, danger, tone }: { name: IconName; danger?: boolean; tone?: Tone }) {
  if (!danger) return <CardWell icon={name} tone={tone} size={40} />;
  return (
    <View style={styles.well}>
      <Icon name={name} size={17} color={INK.danger} />
    </View>
  );
}

/** A count pill before a row's chevron; the accent when it needs an answer. */
function Count({ n, accent }: { n: number; accent?: boolean }) {
  if (n <= 0) return null;
  return (
    <View style={[styles.count, accent ? { backgroundColor: ACCENT.ink } : { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
      <Text style={{ fontFamily: font.family.semibold, fontSize: 13, lineHeight: 17, color: accent ? '#06121F' : INK.muted }}>{n > 99 ? '99+' : n}</Text>
    </View>
  );
}

function RowText({ title, subtitle, danger }: { title: string; subtitle?: string; danger?: boolean }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ fontFamily: font.family.semibold, fontSize: 15.5, lineHeight: 21, color: danger ? INK.danger : INK.hi }}>{title}</Text>
      {subtitle ? <Text style={{ fontFamily: font.family.regular, fontSize: 13.5, lineHeight: 19, color: INK.muted }}>{subtitle}</Text> : null}
    </View>
  );
}

/** A row that opens a page. */
function LinkRow({ icon, tone, title, subtitle, right, onPress, danger, chevron = true, first }: { icon: IconName; tone?: Tone; title: string; subtitle?: string; right?: ReactNode; onPress: () => void; danger?: boolean; chevron?: boolean; first?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
      onPress={onPress}
      style={({ pressed }) => [styles.row, first ? null : styles.rule, pressed ? { opacity: 0.7 } : null]}
    >
      <RowIcon name={icon} danger={danger} tone={tone} />
      <RowText title={title} subtitle={subtitle} danger={danger} />
      {right}
      {chevron ? <Icon name="chevronRight" size={16} color={INK.subtle} /> : null}
    </Pressable>
  );
}

/** A row with a switch. */
function SwitchRow({ icon, tone, title, subtitle, value, onChange, disabled, first }: { icon: IconName; tone?: Tone; title: string; subtitle: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; first?: boolean }) {
  return (
    <View style={[styles.row, first ? null : styles.rule]}>
      <RowIcon name={icon} tone={tone} />
      <RowText title={title} subtitle={subtitle} />
      <Switch
        accessibilityLabel={title}
        accessibilityHint={subtitle}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: ACCENT.ink, false: '#2A2D33' }}
        thumbColor="#F4F8FC"
        ios_backgroundColor="#2A2D33"
        // react-native-web colours the "on" thumb with its own prop.
        {...({ activeThumbColor: '#F4F8FC' } as object)}
      />
    </View>
  );
}

/** A labelled group of rows, as an open list with hairlines between them. */
function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      {title ? <SectionLabel title={title} style={{ paddingHorizontal: 2 }} /> : null}
      <View>{children}</View>
    </View>
  );
}

/** Only mounted for private accounts, so public accounts never fetch requests. */
function FollowRequestsRow() {
  const router = useRouter();
  const q = useFollowRequests();
  const n = flattenPages(q.data).length;
  return <LinkRow icon="userPlus" tone="social" title="Follow requests" subtitle={n ? `${n} waiting for your answer` : 'No one waiting right now'} right={<Count n={n} accent />} onPress={() => router.push('/follow-requests')} />;
}

/** Only mounted for admins and moderators, so members never fetch the queue. */
function ReviewGroup() {
  const router = useRouter();
  const counts = useReviewCounts(true);
  const c = counts.data;
  const n = c ? c.stories + c.updates + c.reels + c.reports : 0;
  return (
    <Group title="FitCraft team">
      <LinkRow
        first
        icon="shield"
        title="Review queue"
        subtitle={c ? (n ? `${n} waiting: stories, updates, reels and reports` : 'Nothing waiting right now') : 'Stories, updates, reels and reports'}
        right={<Count n={n} accent />}
        onPress={() => router.push('/admin/review')}
      />
    </Group>
  );
}

/**
 * Premium is a demo in this build: one switch unlocks expert-led clubs, 40-day
 * cohorts and premium sessions, with no payment. Expert view (demo) shows the
 * expert side on sample clubs, with sample members only.
 */
function DemoGroup() {
  const me = useMeData();
  const premium = useSetPremium();
  const demo = useSetDemoTools();
  return (
    <Group title="Demo features">
      <SwitchRow
        first
        icon="diamond"
        tone="reward"
        title="Premium (demo)"
        subtitle="Expert-led clubs, 40-day cohorts and premium sessions. No payment is taken."
        value={!!me.premium?.active}
        onChange={(active) => premium.mutate(active, { onError: (e) => Alert.alert('Couldn’t change Premium', errorMessage(e)) })}
        disabled={premium.isPending}
      />
      <SwitchRow
        icon="award"
        tone="reward"
        title="Expert view (demo)"
        subtitle="Try the expert review on sample clubs. Only sample members are shown."
        value={!!me.demo?.expertView}
        onChange={(expertView) => demo.mutate({ expertView }, { onError: (e) => Alert.alert('Couldn’t change the demo', errorMessage(e)) })}
        disabled={demo.isPending}
      />
    </Group>
  );
}

/** Explore, saved on this phone: when reel previews move, the "Ready to move?" nudge, and before-and-after photos in real stories. */
function ExploreGroup() {
  const prefs = useExplorePrefs();
  return (
    <View style={{ gap: 14 }}>
      <SectionLabel title="Explore" style={{ paddingHorizontal: 2 }} />
      <View style={{ gap: 10 }}>
        <Text style={{ fontFamily: font.family.semibold, fontSize: 15.5, lineHeight: 21, color: INK.hi, paddingHorizontal: 2 }}>Autoplay reel previews</Text>
        <NeuSegment
          accessibilityLabel="Autoplay reel previews"
          options={[
            { key: 'wifi', label: 'Wi-Fi only' },
            { key: 'always', label: 'Always' },
            { key: 'never', label: 'Never' },
          ]}
          value={prefs.autoplay}
          onChange={(autoplay) => setExplorePref('autoplay', autoplay)}
          height={46}
        />
        <Text style={{ fontFamily: font.family.regular, fontSize: 13.5, lineHeight: 19, color: INK.muted, paddingHorizontal: 2 }}>Previews on Explore stay still when Reduce Motion is on. A reel you open always plays.</Text>
      </View>
      <View>
        <SwitchRow
          first
          icon="walk"
          title="Ready to move? reminder"
          subtitle="After about 20 minutes of reels, a calm nudge to get moving."
          value={prefs.moveNudge}
          onChange={(moveNudge) => setExplorePref('moveNudge', moveNudge)}
        />
        <SwitchRow
          icon="eye"
          title="Show before-and-after photos"
          subtitle="In real stories. When off, each one waits behind a tap."
          value={prefs.beforeAfter}
          onChange={(beforeAfter) => setExplorePref('beforeAfter', beforeAfter)}
        />
      </View>
    </View>
  );
}

export default function Settings() {
  const router = useRouter();
  const me = useMeData();
  const detail = useDetailLevel();
  const [push, setPush] = useState(false);
  useEffect(() => {
    void pushAllowed().then(setPush);
  }, []);
  const update = useUpdateProfile();
  const blocks = useBlocks();
  const { signOut } = useAuth();
  const blockedCount = blocks.data?.length ?? 0;
  const go = (href: Href) => () => router.push(href);

  return (
    <FrostPage fallback="/you" contentStyle={{ gap: 34 }}>
      <Enter>
        <View style={{ gap: 6, paddingHorizontal: 2, marginBottom: 20 }}>
          <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: INK.hi }}>
            Settings
          </Text>
          <Text style={{ fontFamily: font.family.regular, fontSize: 15, lineHeight: 22, color: INK.muted }}>Your account, privacy and how FitCraft looks.</Text>
        </View>
        <GlassCard radius={28} style={styles.profile}>
          <Avatar name={me.displayName} url={me.avatarUrl} size={60} ring />
          <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={1} style={{ fontFamily: font.family.semibold, fontSize: 19, lineHeight: 25, color: INK.hi }}>
              {me.displayName}
            </Text>
            <Text numberOfLines={1} style={{ fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>
              @{me.handle}
            </Text>
          </View>
          <NeuButton label="Edit" icon="edit" height={44} accessibilityLabel={`${me.displayName}, @${me.handle}. Edit profile`} onPress={go('/settings/profile')} />
        </GlassCard>
      </Enter>

      {isStaff(me.role) ? (
        <Enter index={1}>
          <ReviewGroup />
        </Enter>
      ) : null}

      <Enter index={1}>
        <Group title="Account">
          <LinkRow first icon="user" tone="action" title="Profile and photos" subtitle="Name, bio, photos and time zone" onPress={go('/settings/profile')} />
          <LinkRow icon="target" tone="action" title="Body metrics" subtitle="Optional: height, weight, max heart rate" onPress={go('/settings/body-metrics')} />
          <LinkRow icon="send" tone="action" title="My expert requests" subtitle="Questions you have asked verified experts" onPress={go('/experts/requests')} />
          <LinkRow icon="watch" tone="action" title="Devices and health apps" subtitle="Watches, health apps and sensors" onPress={go('/devices')} />
        </Group>
      </Enter>

      <Enter index={2}>
        {/* One section for how FitCraft shows things: each control has its own small label. */}
        <View style={{ gap: 12 }}>
          <SectionLabel title="Display" style={{ paddingHorizontal: 2 }} />
          <Text style={styles.controlLabel}>Units</Text>
          <NeuSegment
            accessibilityLabel="Units"
            options={[
              { key: 'metric', label: 'Metric · km, kg' },
              { key: 'imperial', label: 'Imperial · mi, lb' },
            ]}
            value={me.units}
            onChange={(units) => update.mutate({ units })}
            height={46}
          />
          <Text style={[styles.controlLabel, { marginTop: 10 }]}>How much detail</Text>
          <NeuSegment
            accessibilityLabel="How much detail the profile and progress show"
            options={[
              { key: 'simple', label: 'Simple · the basics' },
              { key: 'detailed', label: 'Detailed · everything' },
            ]}
            value={detail}
            onChange={setDetailLevel}
            height={46}
          />
        </View>
      </Enter>

      <Enter index={3}>
        <ExploreGroup />
      </Enter>

      <Enter index={3}>
        <DemoGroup />
      </Enter>

      <Enter index={3}>
        <Group title="Privacy">
          <SwitchRow
            first
            icon="lock"
            tone="social"
            title="Private account"
            subtitle="New followers need your approval to see your activities and posts."
            value={me.isPrivate}
            onChange={(isPrivate) => update.mutate({ isPrivate })}
            disabled={update.isPending}
          />
          {me.isPrivate ? <FollowRequestsRow /> : null}
          <LinkRow icon="user" tone="social" title="Profile privacy" subtitle="Who sees your Orbit, insights and records" onPress={go('/settings/profile-privacy')} />
          <SwitchRow
            icon="live"
            tone="social"
            title="Show when I'm working out"
            subtitle="Accepted followers and club-mates see you as live at the top of their Feed, with your sport, time and distance. Never your location."
            value={me.shareLive}
            onChange={(shareLive) => update.mutate({ shareLive })}
            disabled={update.isPending}
          />
          <LinkRow icon="eyeOff" tone="social" title="Blocked accounts" subtitle={blockedCount ? `${blockedCount} blocked` : 'People you block appear here'} right={<Count n={blockedCount} />} onPress={go('/settings/blocked')} />
          <LinkRow icon="pin" tone="social" title="Privacy zones" subtitle="Hide route ends near home or work" onPress={go('/settings/privacy-zones')} />
        </Group>
      </Enter>

      <Enter index={3}>
        <Group title="Messages and notifications">
          <LinkRow first icon="chat" tone="social" title="Messages" subtitle="Who can message you, read receipts and previews" onPress={go('/settings/messages')} />
          <SwitchRow
            icon="bell"
            tone="social"
            title="Monday recap and goal news"
            subtitle="A short note on your week every Monday morning, and when you reach a goal."
            value={push}
            onChange={(on) => {
              if (!on) {
                Alert.alert('Turn off notifications', 'You can turn FitCraft notifications off in your phone settings.');
                return;
              }
              void enablePush().then((ok) => {
                setPush(ok);
                if (!ok) Alert.alert('Notifications are off', 'Allow notifications for FitCraft in your phone settings, then try again.');
              });
            }}
          />
        </Group>
      </Enter>
      {update.isError ? <InlineMessage text={errorMessage(update.error)} /> : null}

      <Enter index={4}>
        <Group title="Your data">
          <LinkRow first icon="sparkle" title="Intelligence" subtitle="What it reads, AI use of your records, its history" onPress={go('/settings/intelligence')} />
          <LinkRow icon="shield" title="Privacy and consents" subtitle="AI use of your records, social sharing" onPress={go('/settings/consents')} />
          <LinkRow icon="check" title="Proof of Movement" subtitle="Trust levels and checks. Rewards aren't live yet." onPress={go('/settings/proof-of-movement')} />
        </Group>
      </Enter>

      <Enter index={5}>
        <Group title="Sign out or delete">
          <LinkRow
            first
            icon="logout"
            title="Sign out"
            chevron={false}
            onPress={() =>
              Alert.alert('Sign out?', 'Activities still waiting to upload stay on this phone and upload after you sign in again.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
              ])
            }
          />
          <LinkRow icon="trash" title="Delete account" danger onPress={go('/settings/delete-account')} />
        </Group>
      </Enter>

      <Text style={{ textAlign: 'center', marginTop: 4, fontFamily: font.family.meta, fontSize: 13, lineHeight: 17, color: INK.subtle }}>
        FitCraft {Constants.expoConfig?.version ?? ''} · {me.timeZone}
      </Text>
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 13 },
  rule: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  well: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)' },
  count: { minWidth: 24, height: 24, paddingHorizontal: 7, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  controlLabel: { fontFamily: font.family.semibold, fontSize: 15.5, lineHeight: 21, color: '#F4F8FC', paddingHorizontal: 2 },
});
