import { SHOP_CATEGORIES, SHOP_CATEGORY_LABEL, SNEAKER_CLASS_INFO, type ShopCategory, type WinnerKind, type WinnerRow } from '@fitcraft/shared';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { INK, Pill, PressCard, Section } from '@/components/activity/Parts';
import { CardFooter, CardHeader, CardWell, MediaHeader, StatBlock } from '@/components/frost/CardParts';
import { GlassCard, NeuSegment, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { AnimatedNumber, Avatar, EmptyState, Enter, ErrorState, PressableScale, Skeleton, Text } from '@/components/ui';
import { SneakerArt } from '@/components/vault/SneakerArt';
import { cap, formatToken } from '@/components/vault/VaultUi';
import { useFtcHome, useMarketHome, useProducts, useWinners } from '@/features/market/queries';
import { useTheme } from '@/theme';

import { Chip, ChipRow, Grid, GridSkeleton, HAIRLINE, ModelCard, Price, RowsSkeleton, ShelfCard, TILE, Well } from './Parts';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Rows straight on the page, parted by hairlines that start after the leading mark. */
function OpenList<T extends { id: string }>({ items, inset = 0, render }: { items: T[]; inset?: number; render: (x: T) => ReactNode }) {
  return (
    <View>
      {items.map((x, i) => (
        <View key={x.id}>
          {i ? <View style={{ height: 1, backgroundColor: HAIRLINE, marginLeft: inset }} /> : null}
          {render(x)}
        </View>
      ))}
    </View>
  );
}

/** A small square picture at the start of a row. */
function Thumb({ children }: { children: ReactNode }) {
  return <View style={styles.thumb}>{children}</View>;
}

// ---------------------------------------------------------------- NFTs

/**
 * NFTs: the FitCraft Sneakers collection (the hero, and the one way into the
 * full collection), four models on sale now, then members' listings. Your own
 * sneakers and balance live in the Vault, on your profile.
 */
export function NftsTab() {
  const t = useTheme();
  const router = useRouter();
  const q = useMarketHome();
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isLoading || !q.data) {
    return (
      <View style={{ gap: 34 }}>
        <Skeleton height={420} radius={32} />
        <GridSkeleton rows={1} />
      </View>
    );
  }
  const h = q.data;
  const onSale = h.models.filter((m) => !m.soldOut);
  const shown = (onSale.length ? onSale : h.models).slice(0, 4);
  const lowest = onSale.length ? Math.min(...onSale.map((m) => m.priceFtc)) : null;
  const total = h.collection.models;
  return (
    <View style={{ gap: 36 }}>
      <Enter index={0}>
        <PressCard
          onPress={() => router.push('/market/collection')}
          label={`${h.collection.title}. ${h.collection.subtitle}. ${onSale.length} of ${total} models on sale${lowest != null ? `, from ${formatToken(lowest)} $FTC` : ''}. See all ${total} models`}
          radius={32}
          level="hero"
          blur={false}
        >
          <MediaHeader uri={h.collection.heroUrl} height={252} radius={32} position="bottom" />
          <View style={{ marginTop: -18, paddingHorizontal: 22, paddingBottom: 10, gap: 18 }}>
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 30, lineHeight: 35, letterSpacing: -0.6, fontFamily: t.font.family.semibold, color: INK.title }}>{h.collection.title}</Text>
              <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.body }}>
                {h.collection.subtitle}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <StatBlock value={`${onSale.length}`} unit={`of ${total}`} label="Models on sale" icon="grid" tone="action" size={22} style={{ flex: 1 }} />
              {lowest != null ? <StatBlock value={formatToken(lowest)} unit="$FTC" label="Lowest price" icon="sparkleFour" tone="reward" size={22} style={{ flex: 1 }} /> : null}
            </View>
            <CardFooter label={`See all ${total} models`} tone="action" />
          </View>
        </PressCard>
      </Enter>

      <Enter index={1}>
        <Section title="On sale now">
          {shown.length ? (
            <Grid items={shown} render={(m) => <ModelCard m={m} onPress={() => router.push(`/market/sneakers/${m.slug}`)} />} />
          ) : (
            <Text style={{ marginHorizontal: 2, paddingVertical: 8, fontSize: 15, lineHeight: 21, color: INK.muted }}>Nothing is on sale right now. New pairs show up here when they drop.</Text>
          )}
        </Section>
      </Enter>

      {h.fromMembers.length ? (
        <Enter index={2}>
          <Section title="From members" action="See all" onAction={() => router.push('/vault/market')}>
            <OpenList
              items={h.fromMembers.slice(0, 3)}
              inset={70}
              render={(l) => {
                const name = l.sneaker.class ? SNEAKER_CLASS_INFO[l.sneaker.class].label : `Sneaker #${l.sneaker.tokenId}`;
                return (
                  <PressableScale accessibilityRole="button" accessibilityLabel={`${name} from ${l.seller.displayName}, ${l.priceFtc} FTC`} onPress={() => router.push(`/vault/sneakers/${l.sneaker.id}`)} haptic="light" scaleTo={0.985} style={styles.row}>
                    <Thumb>{l.sneaker.imageUrl ? <Image source={{ uri: l.sneaker.imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <SneakerArt seed={l.sneaker.seed} cls={l.sneaker.class} rarity={l.sneaker.rarity} hatched={l.sneaker.hatched} width={50} background={false} />}</Thumb>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
                        {l.sneaker.rarity ? `${cap(l.sneaker.rarity)} ` : ''}
                        {name} · #{l.sneaker.tokenId}
                      </Text>
                      <Text numberOfLines={1} style={{ fontSize: 13.5, lineHeight: 18, color: INK.meta }}>
                        {l.seller.displayName} · Level {l.sneaker.level}
                      </Text>
                    </View>
                    <Price value={l.priceFtc} size={16} />
                  </PressableScale>
                );
              }}
            />
          </Section>
        </Enter>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- Buy $FTC

/**
 * Buy $FTC (demo): what you have to spend, the packs, and what you bought.
 * Nothing is charged; the one demo notice sits at the foot of the page.
 */
export function FtcTab() {
  const t = useTheme();
  const router = useRouter();
  const q = useFtcHome();
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isLoading || !q.data) {
    return (
      <View style={{ gap: 34 }}>
        <Skeleton height={170} radius={32} />
        <RowsSkeleton count={4} />
      </View>
    );
  }
  const h = q.data;
  return (
    <View style={{ gap: 36 }}>
      <Enter index={0}>
        <GlassCard radius={32} tone="reward" level="hero" style={{ padding: 22, gap: 12 }}>
          <CardHeader icon="wallet" tone="reward" title="Your balance" meta="Demo $FTC" />
          <View accessible accessibilityLabel={`${formatToken(h.balances.FTC)} $FTC to spend`} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <AnimatedNumber value={h.balances.FTC} format={(n) => formatToken(n)} style={{ fontFamily: t.font.family.dot, fontSize: 48, lineHeight: 56, color: INK.title, fontVariant: ['tabular-nums'] }} />
            <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.muted }}>$FTC</Text>
          </View>
          <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>Spend it on sneakers, marathon entries and boosts. Pick a pack below to add more.</Text>
        </GlassCard>
      </Enter>

      <Enter index={1}>
        <Section title="Packs">
          <OpenList
            items={h.packs}
            render={(p) => (
              <PressableScale accessibilityRole="button" accessibilityLabel={`${p.ftc} FTC${p.bonus ? ` plus ${p.bonus} bonus` : ''}, ${inr(p.priceInr)}${p.popular ? ', popular' : ''}`} onPress={() => router.push({ pathname: '/market/review', params: { kind: 'pack', id: p.id } })} haptic="light" scaleTo={0.985} style={[styles.row, { minHeight: 80 }]}>
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Price value={p.ftc} size={22} />
                    {p.popular ? <Pill label="Popular" /> : null}
                  </View>
                  <Text style={{ fontSize: 13.5, lineHeight: 18, color: INK.meta }}>{p.bonus ? `Plus ${p.bonus} bonus $FTC` : 'No bonus'}</Text>
                </View>
                <Text style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>{inr(p.priceInr)}</Text>
                <Icon name="chevronRight" size={16} color={INK.faint} />
              </PressableScale>
            )}
          />
        </Section>
      </Enter>

      <Enter index={2}>
        <Section title="Recent activity">
          {h.recent.length ? (
            <OpenList
              items={h.recent.slice(0, 5)}
              inset={52}
              render={(r) => (
                <View accessible accessibilityLabel={`${r.label}, ${r.amount > 0 ? 'added' : 'spent'} ${formatToken(Math.abs(r.amount))} FTC`} style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <CardWell icon={r.amount > 0 ? 'plus' : 'minus'} tone={r.amount > 0 ? 'reward' : undefined} size={40} />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text numberOfLines={1} style={{ fontSize: 15.5, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
                      {r.label}
                    </Text>
                    <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>{new Date(r.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</Text>
                  </View>
                  <Text numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
                    <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.metric, color: INK.title }}>
                      {r.amount > 0 ? '+' : '−'}
                      {formatToken(Math.abs(r.amount))}
                    </Text>
                    <Text style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}> $FTC</Text>
                  </Text>
                </View>
              )}
            />
          ) : (
            <Text style={{ marginHorizontal: 2, paddingVertical: 8, fontSize: 15, lineHeight: 21, color: INK.muted }}>Packs you add and things you buy with $FTC show up here.</Text>
          )}
        </Section>
      </Enter>
    </View>
  );
}

// ---------------------------------------------------------------- Winners & Earners

/** "+120 $FTC": what a result paid. */
function Reward({ r, size = 15 }: { r: WinnerRow; size?: number }) {
  const t = useTheme();
  if (!r.reward) return null;
  // Number, coin glyph (sage), then the coin's name. It sits on the name's line, so the lines under it have the full width.
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Text numberOfLines={1} style={{ fontSize: size, lineHeight: Math.round(size * 1.3), fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>
        +{formatToken(r.reward.amount)}
      </Text>
      <Icon name={r.reward.asset === 'FTC' ? 'sparkleFour' : 'zap'} size={13} color={TONE.reward.ink} filled />
      <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>
        {r.reward.asset === 'FTC' ? '$FTC' : '$ProFit'}
      </Text>
    </View>
  );
}

const winnerLabel = (r: WinnerRow) =>
  [r.rank ? `Rank ${r.rank}` : null, r.isMe ? 'You' : r.user.displayName, r.result, r.event, r.edition, r.reward ? `earned ${formatToken(r.reward.amount)} ${r.reward.asset === 'FTC' ? 'FTC' : 'ProFit'}` : null].filter(Boolean).join(', ');

/** One of the first three: place (or a medal where there is no rank), the person, what they did and what it paid. */
function TopRow({ r }: { r: WinnerRow }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={winnerLabel(r)} style={{ minHeight: 84, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft }}>
        {r.rank ? <Text style={{ fontSize: 16, lineHeight: 20, fontFamily: t.font.family.metric, color: TONE.reward.ink, fontVariant: ['tabular-nums'] }}>{r.rank}</Text> : <Icon name="award" size={16} color={TONE.reward.ink} />}
      </View>
      <Avatar name={r.user.displayName} url={r.user.avatarUrl} size={48} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.semibold, color: INK.title }}>
          {r.isMe ? 'You' : r.user.displayName}
        </Text>
        {/* What they did and what it paid share a line: the name above keeps the full width. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: 14.5, lineHeight: 19, color: INK.body }}>
            {r.result}
          </Text>
          <Reward r={r} size={16} />
        </View>
        <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>
          {[r.event, r.edition].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </View>
  );
}

function WinnerLine({ r }: { r: WinnerRow }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={winnerLabel(r)} style={{ minHeight: 76, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {r.rank ? (
        <View style={{ width: 24, alignItems: 'center' }}>
          <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.metric, color: INK.muted, fontVariant: ['tabular-nums'] }}>{r.rank}</Text>
        </View>
      ) : null}
      <Avatar name={r.user.displayName} url={r.user.avatarUrl} size={42} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
          {r.isMe ? 'You' : r.user.displayName}
        </Text>
        {r.result || r.reward ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 19, color: INK.body }}>
              {r.result}
            </Text>
            <Reward r={r} />
          </View>
        ) : null}
        <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 17, color: INK.meta }}>
          {[r.event, r.edition].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </View>
  );
}

/** Winners & Earners: the first three up top, then your own results, then everyone else. */
export function WinnersTab() {
  const t = useTheme();
  const [kind, setKind] = useState<WinnerKind>('marathons');
  const q = useWinners(kind);
  const f = q.data;
  const top = f?.rows.slice(0, 3) ?? [];
  const rest = f?.rows.slice(3) ?? [];
  const heading = kind === 'earners' ? 'Top earners this week' : kind === 'marathons' ? 'Latest marathon results' : 'Latest challenge results';
  return (
    <View style={{ gap: 30 }}>
      <NeuSegment
        options={[
          { key: 'marathons', label: 'Marathons' },
          { key: 'challenges', label: 'Challenges' },
          { key: 'earners', label: 'Top earners' },
        ]}
        value={kind}
        onChange={setKind}
        height={46}
        accessibilityLabel="Results"
      />
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || !f ? (
        <View style={{ gap: 30 }}>
          <Skeleton height={300} radius={32} />
          <RowsSkeleton count={3} />
        </View>
      ) : (
        <View style={{ gap: 36 }}>
          {top.length ? (
            <Enter index={0}>
              <GlassCard radius={32} tone="reward" style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                  <Well icon="trophy" tone="reward" size={36} />
                  <Text accessibilityRole="header" style={{ flex: 1, fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>
                    {heading}
                  </Text>
                </View>
                {top.map((r, i) => (
                  <View key={r.id} style={{ borderTopWidth: i ? 1 : 0, borderColor: 'rgba(255,255,255,0.08)' }}>
                    <TopRow r={r} />
                  </View>
                ))}
              </GlassCard>
            </Enter>
          ) : (
            <EmptyState icon="trophy" title="No results yet" body="Finished marathons and challenges show here." />
          )}

          {f.mine.length ? (
            <Enter index={1}>
              <Section title="Your results">
                <OpenList items={f.mine} render={(r) => <WinnerLine r={r} />} />
              </Section>
            </Enter>
          ) : null}

          {rest.length ? (
            <Enter index={2}>
              <Section title={kind === 'earners' ? 'More this week' : 'More results'}>
                <OpenList items={rest} render={(r) => <WinnerLine r={r} />} />
              </Section>
            </Enter>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 8, marginHorizontal: 2 }}>
            <Icon name="eyeOff" size={15} color={INK.muted} />
            <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: INK.muted }}>Only results members chose to show appear here.</Text>
          </View>
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------- Fitness Shop

/** Fitness Shop (demo): kit for yoga, strength, recovery and running. Nothing is charged or shipped. */
export function ShopTab() {
  const router = useRouter();
  const [category, setCategory] = useState<ShopCategory | null>(null);
  const q = useProducts(category);
  return (
    <View style={{ gap: 22 }}>
      <ChipRow label="Category">
        {([null, ...SHOP_CATEGORIES] as (ShopCategory | null)[]).map((c) => (
          <Chip key={c ?? 'all'} label={c ? SHOP_CATEGORY_LABEL[c] : 'All'} on={c === category} onPress={() => setCategory(c)} />
        ))}
      </ChipRow>
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || !q.data ? (
        <GridSkeleton />
      ) : q.data.length ? (
        <Grid
          items={q.data}
          render={(p) => (
            <ShelfCard
              label={`${p.name}, ${inr(p.priceInr)}`}
              onPress={() => router.push(`/market/products/${p.slug}`)}
              image={p.imageUrl ? <Image source={{ uri: p.imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} /> : null}
              badge={p.sample ? <Pill onPhoto label="Sample" /> : null}
              title={p.name}
              line={SHOP_CATEGORY_LABEL[p.category]}
              price={<ShopPrice value={p.priceInr} />}
            />
          )}
        />
      ) : (
        <EmptyState icon="search" title="Nothing here yet" body="Try another category." action={category ? { label: 'Show everything', onPress: () => setCategory(null) } : undefined} />
      )}
    </View>
  );
}

function ShopPrice({ value }: { value: number }) {
  const t = useTheme();
  return <Text style={{ fontSize: 18, lineHeight: 23, fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>{inr(value)}</Text>;
}

const styles = StyleSheet.create({
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 14 },
  thumb: { width: 56, height: 56, borderRadius: 16, overflow: 'hidden', backgroundColor: TILE, alignItems: 'center', justifyContent: 'center' },
});
