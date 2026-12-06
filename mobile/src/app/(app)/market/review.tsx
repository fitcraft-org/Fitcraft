import { FTC_PACKS, type PurchaseKind, type PurchaseReceipt } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { Anim } from '@/components/Anim';
import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { HoldToStart } from '@/components/frost/HoldToStart';
import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { DemoNote, HAIRLINE } from '@/components/market/Parts';
import { Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { formatToken } from '@/components/vault/VaultUi';
import { usePurchase, useQuote } from '@/features/market/queries';
import { useEquip } from '@/features/vault/queries';
import { errorMessage } from '@/lib/api';
import { newIdempotencyKey } from '@/lib/idempotency';
import { useTheme } from '@/theme';

const KINDS: readonly PurchaseKind[] = ['model', 'listing', 'pack', 'product'];
const DEMO = 'Demo chain: no real money changes hands.';
const DEMO_SHOP = 'Demo shop: nothing is charged or shipped.';

/** One line of the summary: what it is on the left, the amount on the right, and a plain note under it where one helps. */
function Line({ label, value, note }: { label: string; value: string; note?: string }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${label}: ${value}${note ? `. ${note}` : ''}`} style={{ paddingVertical: 12, gap: 3 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 16 }}>
        <Text style={{ fontSize: 15.5, lineHeight: 21, color: INK.muted }}>{label}</Text>
        <Text style={{ flexShrink: 1, textAlign: 'right', fontSize: 16, lineHeight: 21, fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>{value}</Text>
      </View>
      {note ? <Text style={{ fontSize: 13, lineHeight: 18, color: INK.meta }}>{note}</Text> : null}
    </View>
  );
}

function Rule() {
  return <View style={{ height: 1, backgroundColor: HAIRLINE }} />;
}

/** The receipt: confetti, a success buzz, what you got, the numbers, and what to do next. */
function Receipt({ r, onDone }: { r: PurchaseReceipt; onDone: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const equip = useEquip();
  const [worn, setWorn] = useState(false);
  const paid = r.currency === 'FTC' ? `${formatToken(r.total)} $FTC` : 'Nothing was charged';
  return (
    <Animated.View entering={FadeIn.duration(260).reduceMotion(ReduceMotion.System)} style={{ gap: 28 }}>
      <GlassCard radius={32} tone="reward" style={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 26, gap: 10, alignItems: 'center' }}>
        <Anim name="celebrate" width={120} loop={false} />
        <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34, letterSpacing: -0.4, fontFamily: t.font.family.semibold, color: INK.title, textAlign: 'center' }}>
          {r.kind === 'pack' ? `${r.item} added` : r.kind === 'product' ? 'Order placed (demo)' : `${r.item} is yours`}
        </Text>
        <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body, textAlign: 'center' }}>{r.kind === 'pack' ? 'It is in your Vault, on your profile.' : r.kind === 'product' ? 'A demo order: nothing is charged or shipped.' : 'It is in your Vault, on your profile, ready to wear.'}</Text>
      </GlassCard>

      <View style={{ gap: 6 }}>
        <Text accessibilityRole="header" style={{ marginHorizontal: 2, fontSize: 19, lineHeight: 25, letterSpacing: -0.2, fontFamily: t.font.family.semibold, color: INK.title }}>
          Receipt
        </Text>
        <View style={{ marginHorizontal: 2 }}>
          <Line label="Item" value={r.item} />
          <Rule />
          <Line label="Paid" value={paid} />
          <Rule />
          <Line label="Balance now" value={`${formatToken(r.balances.FTC)} $FTC`} />
          {r.txHash ? (
            <>
              <Rule />
              <Line label="Transaction" value={`${r.txHash.slice(0, 10)}…`} note="Recorded on the FitCraft Demo Chain." />
            </>
          ) : null}
        </View>
        <DemoNote text={r.kind === 'product' ? DEMO_SHOP : DEMO} style={{ marginTop: 8 }} />
      </View>

      <View style={{ gap: 12 }}>
        {r.sneaker ? (
          <NeuButton
            label={worn ? 'On for your next session' : 'Wear it on your next run'}
            icon={worn ? 'check' : 'sneaker'}
            wellIcon
            height={56}
            disabled={worn || equip.isPending}
            onPress={() =>
              equip.mutate(r.sneaker!.id, {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
                  setWorn(true);
                },
                onError: (e) => Alert.alert("Couldn't put it on", errorMessage(e)),
              })
            }
          />
        ) : null}
        {/* The Vault lives on your profile; these open the part of it this purchase changed. */}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {r.kind === 'pack' ? (
            <NeuButton label="See your balance" icon="wallet" height={52} accessibilityHint="Opens your Vault" onPress={() => router.replace('/vault')} style={{ flex: 1 }} />
          ) : r.kind !== 'product' ? (
            <NeuButton label="See your sneakers" icon="sneaker" height={52} accessibilityHint="Opens the sneakers in your Vault" onPress={() => router.replace('/vault/sneakers')} style={{ flex: 1 }} />
          ) : null}
          <NeuButton label="Done" height={52} onPress={onDone} style={{ flex: 1 }} />
        </View>
      </View>
    </Animated.View>
  );
}

/**
 * Review purchase: the item, price, fee and total, and your balance after,
 * read top to bottom. Hold to confirm (a filling ring with a success buzz) so
 * nothing is bought by a stray tap. Everything runs on the demo chain.
 */
export default function ReviewPurchase() {
  const t = useTheme();
  const router = useRouter();
  const p = useLocalSearchParams<{ kind: string; id: string; qty?: string }>();
  const kind = (KINDS.includes(p.kind as PurchaseKind) ? p.kind : 'model') as PurchaseKind;
  const qty = Math.max(1, Math.min(5, Number(p.qty) || 1));
  const quote = useQuote(kind, p.id, qty);
  const buy = usePurchase(kind, p.id);
  const key = useRef<string | null>(null);
  const [receipt, setReceipt] = useState<PurchaseReceipt | null>(null);
  const q = quote.data;
  const unit = q?.currency === 'INR' ? '' : ' $FTC';
  const money = (n: number) => (q?.currency === 'INR' ? `₹${n.toLocaleString('en-IN')}` : `${formatToken(n)}${unit}`);
  const short = q && !q.enough && q.balance != null ? q.total - q.balance : 0;
  const pack = short > 0 ? (FTC_PACKS.find((x) => x.ftc + x.bonus >= short) ?? FTC_PACKS[FTC_PACKS.length - 1]) : null;
  const demo = kind === 'product' ? DEMO_SHOP : DEMO;
  const ready = !receipt && !!q && q.enough;

  const confirm = () => {
    key.current ??= newIdempotencyKey();
    buy.mutate(
      { idempotencyKey: key.current, ...(kind === 'product' ? { qty } : {}) },
      {
        onSuccess: (r) => setReceipt(r),
        onError: (e) => Alert.alert("Couldn't complete the purchase", errorMessage(e)),
      },
    );
  };

  return (
    <FrostPage
      scene="market"
      title={receipt ? 'Done' : kind === 'product' ? 'Review order' : 'Review purchase'}
      fallback="/"
      contentStyle={{ gap: 26 }}
      footer={
        ready ? (
          <View style={{ gap: 12 }}>
            <DemoNote center text={demo} />
            <HoldToStart text={buy.isPending ? 'Confirming…' : 'Hold to confirm'} hint="Hold to confirm the purchase" label={`Confirm ${q.item} for ${money(q.total)}`} onStart={confirm} disabled={buy.isPending} />
          </View>
        ) : null
      }
      footerSpace={ready ? 110 : 0}
    >
      {receipt ? (
        <Receipt r={receipt} onDone={() => router.back()} />
      ) : quote.isError ? (
        <ErrorState error={quote.error} onRetry={() => void quote.refetch()} />
      ) : quote.isLoading || !q ? (
        <SkeletonOut style={{ gap: 20 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading your order">
          <Skeleton height={16} width="35%" />
          <Skeleton height={32} width="75%" />
          <Skeleton height={300} radius={30} />
        </SkeletonOut>
      ) : (
        <>
          <Enter index={0}>
            <View style={{ gap: 6, marginHorizontal: 2 }}>
              <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.meta }}>{kind === 'pack' ? 'Buy $FTC' : kind === 'product' ? 'Fitness Shop' : 'FitCraft Sneakers'}</Text>
              <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title }}>
                {q.item}
                {kind === 'product' && qty > 1 ? ` × ${qty}` : ''}
              </Text>
            </View>
          </Enter>

          <Enter index={1}>
            <GlassCard radius={30} style={{ paddingHorizontal: 22, paddingVertical: 12 }}>
              <Line label="Item price" value={money(q.price)} />
              <Rule />
              <Line label="Fee" value={q.fee ? money(q.fee) : 'None'} note={q.feeLine} />
              <Rule />
              <View accessible accessibilityLabel={`Total: ${money(q.total)}`} style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 16, paddingVertical: 16 }}>
                <Text style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.semibold, color: INK.title }}>Total</Text>
                <Text style={{ flexShrink: 1, textAlign: 'right', fontSize: 34, lineHeight: 40, fontFamily: t.font.family.dot, color: INK.title, fontVariant: ['tabular-nums'] }}>{money(q.total)}</Text>
              </View>
              {q.balance != null ? (
                <>
                  <Rule />
                  <Line label="Your balance" value={`${formatToken(q.balance)} $FTC`} />
                  <Rule />
                  <Line label="Balance after" value={q.balanceAfter != null && q.enough ? `${formatToken(q.balanceAfter)} $FTC` : '—'} note={q.enough ? undefined : 'Not enough $FTC for this yet.'} />
                </>
              ) : null}
            </GlassCard>
          </Enter>

          {q.enough ? null : (
            <Enter index={2}>
              <View style={{ gap: 16 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 2 }}>
                  <Icon name="alert" size={20} color={t.colors.warning} />
                  <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>You need {formatToken(short)} more $FTC for this.</Text>
                </View>
                {pack ? <NeuButton label={`Get ${pack.ftc + pack.bonus} FTC (demo)`} icon="wallet" wellIcon height={56} onPress={() => router.push({ pathname: '/market/review', params: { kind: 'pack', id: pack.id } })} /> : null}
                <DemoNote text={demo} />
              </View>
            </Enter>
          )}
        </>
      )}
    </FrostPage>
  );
}
