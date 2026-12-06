import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Avatar, Enter, ErrorState, PhotoHeaderScreen, PressableScale, Skeleton, Text } from '@/components/ui';
import { Hairline, Tag, Well, useVaultType } from '@/components/vault/VaultUi';
import { useExpert } from '@/features/community/queries';
import { humanize } from '@/lib/format';
import { photoFor, type PhotoName } from '@/lib/photos';
import { useTheme } from '@/theme';

/** A header photo that suits the expert's discipline (people only from stock photos). */
function disciplinePhoto(discipline: string, seed: string) {
  const d = discipline.toLowerCase();
  const pool: PhotoName[] = d.includes('diet') || d.includes('nutri') ? ['coach', 'meal'] : d.includes('yoga') ? ['yoga', 'breath', 'stretch'] : d.includes('physio') ? ['stretch', 'coach'] : ['coach', 'pushup', 'strength'];
  return photoFor(seed, pool);
}

export default function ExpertDetailScreen() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const q = useExpert(userId);

  if (q.isLoading) {
    return (
      <FrostPage scene="clubs" title="Expert" fallback="/experts">
        <View style={{ gap: 16 }} accessibilityLabel="Loading expert">
          <Skeleton width={92} height={92} radius={46} />
          <Skeleton width="60%" height={28} />
          <Skeleton width="35%" height={15} />
          <Skeleton height={110} radius={20} style={{ marginTop: 12 }} />
          <Skeleton height={140} radius={20} />
        </View>
      </FrostPage>
    );
  }
  if (q.isError || !q.data) {
    return (
      <FrostPage scene="clubs" title="Expert" fallback="/experts">
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </FrostPage>
    );
  }
  const e = q.data;
  return (
    <PhotoHeaderScreen
      source={disciplinePhoto(e.discipline, e.user.id)}
      title={e.user.displayName}
      heroHeight={300}
      overlap={110}
      footer={<NeuButton label="Send a request" icon="send" wellIcon height={56} onPress={() => router.push(`/experts/request/${e.user.id}`)} />}
    >
      <Enter>
        <View style={{ gap: 14 }}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`${e.user.displayName}'s profile`}
            onPress={() => router.push(`/users/${e.user.handle}`)}
            scaleTo={0.97}
            style={{ alignSelf: 'flex-start' }}
          >
            <View style={{ padding: 4, borderRadius: 60, backgroundColor: t.colors.background }}>
              <Avatar name={e.user.displayName} url={e.user.avatarUrl} size={92} ring={e.isVerified} />
            </View>
          </PressableScale>
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text accessibilityRole="header" numberOfLines={2} style={{ flexShrink: 1, fontFamily: t.font.family.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: INK.title }}>
                {e.user.displayName}
              </Text>
              {e.isVerified ? <Icon name="shield" size={20} color={TONE.social.ink} filled /> : null}
            </View>
            <Text style={[type.label, { color: INK.muted }]}>{humanize(e.discipline)}</Text>
          </View>
          {e.isVerified ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="check" size={14} color={INK.meta} strokeWidth={2.6} />
              <Text style={[type.meta, { flex: 1 }]}>
                {e.verifiedAt ? `Credentials verified by FitCraft · ${new Date(e.verifiedAt).toLocaleDateString()}` : 'Credentials verified by FitCraft'}
              </Text>
            </View>
          ) : null}
        </View>
      </Enter>

      <Enter index={1}>
        <View style={{ gap: 12 }}>
          <Text style={{ fontFamily: t.font.family.semibold, fontSize: 18, lineHeight: 25, color: INK.title }}>{e.headline}</Text>
          <Text style={[type.body, { fontSize: 16, lineHeight: 24 }]}>{e.biography}</Text>
          {e.areas.length ? (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
              {e.areas.map((a) => (
                <Tag key={a} label={humanize(a)} />
              ))}
            </View>
          ) : null}
          {e.languages.length ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="globe" size={14} color={INK.meta} />
              <Text style={[type.meta, { flex: 1 }]}>Speaks {e.languages.join(', ')}</Text>
            </View>
          ) : null}
        </View>
      </Enter>

      {e.services.length ? (
        <Enter index={2}>
          <Section title="Services" style={{ marginTop: 12 }}>
            <View>
              {e.services.map((s, i) => (
                <View key={s.title}>
                  {i ? <Hairline /> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 12 }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={type.rowTitle}>{s.title}</Text>
                      <Text style={type.meta}>{humanize(s.format)}</Text>
                    </View>
                    {s.priceInr != null ? <Text style={[type.number, { fontSize: 19, lineHeight: 24 }]}>₹{s.priceInr.toLocaleString('en-IN')}</Text> : null}
                  </View>
                </View>
              ))}
            </View>
            <Text style={type.meta}>Prices are set by the expert. Payments are not taken in the app yet.</Text>
          </Section>
        </Enter>
      ) : null}

      {e.credentials.length ? (
        <Enter index={3}>
          <Section title="Credentials" style={{ marginTop: 12 }}>
            <View>
              {e.credentials.map((c, i) => (
                <View key={`${c.title}-${c.issuer}`}>
                  {i ? <Hairline inset={56} /> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingVertical: 10 }}>
                    <Well icon="award" tone="social" size={42} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={type.rowTitle}>{c.title}</Text>
                      <Text style={type.meta}>
                        {c.issuer}
                        {c.year ? ` · ${c.year}` : ''}
                      </Text>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          </Section>
        </Enter>
      ) : null}

      {e.availabilityNote ? (
        <Enter index={4}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <View style={{ paddingTop: 2 }}>
              <Icon name="clock" size={15} color={INK.meta} />
            </View>
            <Text style={[type.meta, { flex: 1 }]}>Availability: {e.availabilityNote}</Text>
          </View>
        </Enter>
      ) : null}
    </PhotoHeaderScreen>
  );
}
