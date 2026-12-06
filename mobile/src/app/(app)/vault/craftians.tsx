import type { Proposal } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { CARD_HAIRLINE, CardHeader, StatBlock } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Enter, ErrorState, PressableScale, Sheet, Skeleton, SkeletonOut, Text, TextField } from '@/components/ui';
import {
  DemoChainNote,
  Hairline,
  OpenList,
  Tag,
  Well,
  cap,
  formatToken,
  useVaultType,
} from '@/components/vault/VaultUi';
import {
  useCraftian,
  useCreateProposal,
  useProposals,
  useStake,
  useUnstake,
  useVault,
  useVote, refreshVault } from '@/features/vault/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/** One proposal, open on the page: who and when, what it asks, and the options as tappable bars with their share in words. */
function ProposalBlock({ p }: { p: Proposal }) {
  const type = useVaultType();
  const vote = useVote();
  const total = p.tallies.reduce((s, x) => s + x, 0);
  const [now] = useState(() => Date.now());
  const days = Math.max(0, Math.ceil((new Date(p.endsAt).getTime() - now) / 86_400_000));
  const open = p.status === 'open';
  return (
    <View style={{ gap: 14, paddingVertical: 18 }}>
      <View style={{ gap: 4 }}>
        <Text style={[type.rowTitle, { fontSize: 17, lineHeight: 23 }]}>{p.title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name={open ? 'clock' : 'check'} size={14} color={INK.meta} />
          <Text style={[type.meta, { flex: 1 }]}>
            {open ? `${days} day${days === 1 ? '' : 's'} left` : 'Closed'} · by {p.author}
          </Text>
        </View>
        <Text style={[type.body, { marginTop: 4 }]}>{p.body}</Text>
      </View>
      <View style={{ gap: 8 }}>
        {p.options.map((o, i) => {
          const pct = total ? Math.round((p.tallies[i]! / total) * 100) : 0;
          const mine = p.myVote === i;
          return (
            <PressableScale
              key={o}
              accessibilityRole="button"
              accessibilityLabel={`${o}, ${pct} percent${mine ? ', your vote' : ''}`}
              accessibilityHint={open ? 'Votes for this option' : 'Voting has closed'}
              accessibilityState={{ selected: mine, disabled: !open || vote.isPending }}
              disabled={!open || vote.isPending}
              haptic="selection"
              onPress={() =>
                vote.mutate(
                  { id: p.id, choice: i },
                  { onError: (e) => Alert.alert("Couldn't vote", errorMessage(e)) },
                )
              }
              style={[
                styles.option,
                {
                  borderColor: mine ? ACCENT.ink : 'rgba(255,255,255,0.10)',
                  opacity: open ? 1 : 0.7,
                },
              ]}
            >
              <View
                style={[
                  StyleSheet.absoluteFill,
                  {
                    width: `${pct}%`,
                    backgroundColor: mine ? TONE.action.soft : 'rgba(255,255,255,0.06)',
                  },
                ]}
              />
              {mine ? <Icon name="check" size={15} color={ACCENT.ink} /> : null}
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[type.label, { color: INK.title }]}>{o}</Text>
                {mine ? <Text style={[type.meta, { fontSize: 13 }]}>Your vote</Text> : null}
              </View>
              <Text style={[type.meta, { fontVariant: ['tabular-nums'] }]}>
                {pct}% · {formatToken(p.tallies[i]!)}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

/** Craftians: the premium tier. Stake $FTC for multipliers and status, and govern FitCraft. */
export default function CraftiansScreen() {
  const t = useTheme();
  const type = useVaultType();
  const c = useCraftian();
  const vault = useVault();
  const proposals = useProposals();
  const stake = useStake();
  const unstake = useUnstake();
  const create = useCreateProposal();
  const [amount, setAmount] = useState('');
  const [proposing, setProposing] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const n = Number(amount);
  const fail = (title: string) => (e: unknown) => Alert.alert(title, errorMessage(e));
  const win = () =>
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  const d = c.data;
  const available = vault.data?.balances.FTC ?? 0;

  return (
    <>
      <FrostPage
        scene="market"
        title="Craftians"
        onRefresh={refreshVault}
        titleIcon="shield"
        fallback="/vault"
        keyboard
        contentStyle={{ gap: 34 }}
      >
        {c.isLoading ? (
          <SkeletonOut style={{ gap: 34 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading Craftians">
            <Skeleton height={280} radius={32} />
            <Skeleton height={64} radius={16} />
            <Skeleton height={64} radius={16} />
          </SkeletonOut>
        ) : c.isError || !d ? (
          <ErrorState
            error={c.error}
            onRetry={() => void c.refetch()}
            title="Couldn't load Craftians"
          />
        ) : (
          <>
            <Enter>
              <GlassCard tone="reward" radius={32} style={{ padding: 22, gap: 16 }}>
                <CardHeader
                  icon="shield"
                  tone="reward"
                  title={d.isCraftian ? 'You are a Craftian' : 'Not a Craftian yet'}
                  meta="FitCraft's premium members"
                />
                <View
                  style={{ gap: 4 }}
                  accessible
                  accessibilityLabel={`Your rewards are multiplied by ${d.multiplier}. ${d.tier === 'none' ? 'No stake yet' : `${cap(d.tier)} tier`}`}
                >
                  <Text
                    style={{
                      fontFamily: t.font.family.dot,
                      fontSize: 56,
                      lineHeight: 64,
                      color: INK.title,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    ×{d.multiplier}
                  </Text>
                  <Text style={type.body}>
                    on every $ProFit reward ·{' '}
                    {d.tier === 'none' ? 'No stake yet' : `${cap(d.tier)} tier`}
                  </Text>
                </View>
                <Text style={type.body}>
                  Stake (set aside) $FTC to earn more on every workout and to vote on what FitCraft
                  does next.{d.isCraftian ? '' : ' Stake 1,000 $FTC to become a Craftian.'}
                </Text>
                <View style={{ flexDirection: 'row', gap: 20 }}>
                  <StatBlock
                    value={formatToken(d.staked)}
                    unit="$FTC"
                    label="Staked"
                    icon="lock"
                    tone="reward"
                    accessibilityLabel={`Staked ${formatToken(d.staked)} $FTC`}
                    style={{ flex: 1 }}
                  />
                  <StatBlock
                    value={formatToken(available)}
                    unit="$FTC"
                    label="Available"
                    icon="wallet"
                    tone="reward"
                    accessibilityLabel={`Available ${formatToken(available)} $FTC`}
                    style={{ flex: 1 }}
                  />
                </View>
                <View style={{ paddingTop: 14, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
                  <DemoChainNote text="Demo $FTC. No real money is staked." />
                </View>
              </GlassCard>
            </Enter>

            <Enter index={1}>
              <Section title="Stake or unstake">
                <TextField
                  label="Amount ($FTC)"
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  placeholder="e.g. 500"
                />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <NeuButton
                    label={stake.isPending ? 'Staking…' : 'Stake'}
                    icon="lock"
                    wellIcon
                    height={54}
                    disabled={!(n > 0) || stake.isPending}
                    onPress={() =>
                      stake.mutate(n, {
                        onSuccess: () => (setAmount(''), win()),
                        onError: fail("Couldn't stake"),
                      })
                    }
                    style={{ flex: 1 }}
                  />
                  <NeuButton
                    label={unstake.isPending ? 'Unstaking…' : 'Unstake'}
                    height={54}
                    disabled={!(n > 0) || n > d.staked || unstake.isPending}
                    onPress={() =>
                      unstake.mutate(n, {
                        onSuccess: () => setAmount(''),
                        onError: fail("Couldn't unstake"),
                      })
                    }
                    style={{ flex: 1 }}
                  />
                </View>
                <Text style={type.meta}>
                  Your stake multiplies every $ProFit reward. A Craftian pass from the shop also
                  grants Craftian status.
                </Text>
                <OpenList>
                  {d.tiers
                    .filter((x) => x.tier !== 'none')
                    .map((x) => {
                      const current = d.tier === x.tier;
                      return (
                        <View
                          key={x.tier}
                          style={styles.row}
                          accessible
                          accessibilityLabel={`${cap(x.tier)} tier: stake ${formatToken(x.minStake)} $FTC or more for ${x.multiplier} times rewards${current ? '. Your tier' : ''}`}
                        >
                          <Well icon="shield" tone={current ? 'reward' : undefined} />
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text style={type.rowTitle}>{cap(x.tier)}</Text>
                            <Text style={type.meta}>
                              Stake {formatToken(x.minStake)} $FTC or more
                            </Text>
                          </View>
                          <View style={{ alignItems: 'flex-end', gap: 4 }}>
                            <Text style={type.number}>×{x.multiplier}</Text>
                            {current ? <Tag icon="check" tone="reward" label="Your tier" /> : null}
                          </View>
                        </View>
                      );
                    })}
                </OpenList>
              </Section>
            </Enter>

            <Enter index={2}>
              <Section title="Craftian perks">
                <OpenList>
                  {d.perks.map((p) => (
                    <View
                      key={p.title}
                      style={styles.row}
                      accessible
                      accessibilityLabel={`${p.title}. ${p.body}. ${p.unlocked ? 'Unlocked' : 'Locked'}`}
                    >
                      <Well
                        icon={p.unlocked ? 'check' : 'lock'}
                        tone={p.unlocked ? 'reward' : undefined}
                      />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={type.rowTitle}>{p.title}</Text>
                        <Text style={type.meta}>{p.body}</Text>
                        <Text
                          style={[
                            type.meta,
                            { fontSize: 13, color: p.unlocked ? INK.body : INK.meta },
                          ]}
                        >
                          {p.unlocked ? 'Unlocked' : 'Locked'}
                        </Text>
                      </View>
                    </View>
                  ))}
                </OpenList>
              </Section>
            </Enter>

            <Enter index={3}>
              <Section
                title="Governance"
                action={d.isCraftian ? 'New proposal' : undefined}
                onAction={() => setProposing(true)}
                style={{ gap: 4 }}
              >
                {proposals.isLoading ? (
                  <View style={{ gap: 14, paddingTop: 10 }}>
                    <Skeleton height={120} radius={16} />
                    <Skeleton height={120} radius={16} />
                  </View>
                ) : proposals.isError ? (
                  <ErrorState
                    error={proposals.error}
                    onRetry={() => void proposals.refetch()}
                    title="Couldn't load proposals"
                  />
                ) : !proposals.data?.length ? (
                  <Text style={[type.body, { paddingVertical: 12 }]}>
                    No proposals yet.{' '}
                    {d.isCraftian ? 'Start the first one.' : 'Craftians can start one.'}
                  </Text>
                ) : (
                  proposals.data.map((p, i) => (
                    <View key={p.id}>
                      {i ? <Hairline /> : null}
                      <ProposalBlock p={p} />
                    </View>
                  ))
                )}
                {proposals.data?.length ? (
                  <Text style={[type.meta, { marginHorizontal: 2, paddingTop: 6 }]}>
                    Votes are weighted by the $FTC you hold and stake.
                    {d.isCraftian ? '' : ' Only Craftians can start a proposal.'}
                  </Text>
                ) : d.isCraftian ? null : (
                  <Text style={[type.meta, { marginHorizontal: 2 }]}>Only Craftians can start a proposal.</Text>
                )}
              </Section>
            </Enter>
          </>
        )}
      </FrostPage>

      <Sheet visible={proposing} onClose={() => setProposing(false)} title="New proposal">
        <View style={{ gap: 16 }}>
          <TextField
            label="Title"
            value={title}
            onChangeText={setTitle}
            placeholder="What should FitCraft do?"
          />
          <TextField
            label="Details"
            value={body}
            onChangeText={setBody}
            multiline
            placeholder="Why it matters and how it would work"
          />
          <Text style={type.meta}>Voting stays open for 7 days.</Text>
          <NeuButton
            label={create.isPending ? 'Publishing…' : 'Publish proposal'}
            icon="send"
            wellIcon
            height={54}
            disabled={title.trim().length < 6 || body.trim().length < 10 || create.isPending}
            onPress={() =>
              create.mutate(
                { title: title.trim(), body: body.trim(), days: 7 },
                {
                  onSuccess: () => {
                    setTitle('');
                    setBody('');
                    setProposing(false);
                  },
                  onError: fail("Couldn't publish"),
                },
              )
            }
          />
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  option: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
});
