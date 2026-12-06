import { ASSET_LABELS, type ChainTx, type LedgerEntry } from '@fitcraft/shared';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton, NeuSegment } from '@/components/frost/Matte';
import { Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import {
  ASSET_ICONS,
  DemoChainPill,
  OpenList,
  Well,
  formatToken,
  shortHash,
  useVaultType,
} from '@/components/vault/VaultUi';
import { flattenPages } from '@/features/social/queries';
import { useLedger, useTxs, refreshVault } from '@/features/vault/queries';

const DAY = 86_400_000;

function time(iso: string) {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

/** The member's own calendar day of a moment, as a sortable key. */
function dayKey(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** Items in the order they arrived, cut into days: Today, Yesterday, then the date. */
function byDay<T extends { createdAt: string }>(
  items: T[],
  now: number,
): { key: string; title: string; items: T[] }[] {
  const today = dayKey(now);
  const yesterday = dayKey(now - DAY);
  const groups: { key: string; title: string; items: T[] }[] = [];
  for (const item of items) {
    const at = new Date(item.createdAt);
    const key = dayKey(at.getTime());
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else
      groups.push({
        key,
        title:
          key === today
            ? 'Today'
            : key === yesterday
              ? 'Yesterday'
              : at.toLocaleDateString('en-IN', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                }),
        items: [item],
      });
  }
  return groups;
}

/** One reward or spend: what it was, when, and the signed amount with a word beside it. */
function LedgerRow({ e }: { e: LedgerEntry }) {
  const type = useVaultType();
  const earned = e.amount > 0;
  const word = e.amount === 0 ? 'no change' : earned ? 'earned' : 'spent';
  const amount = `${earned ? '+' : ''}${formatToken(e.amount)}`;
  return (
    <View
      style={{
        minHeight: 72,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingVertical: 12,
      }}
      accessible
      accessibilityLabel={`${e.label}. ${word} ${formatToken(Math.abs(e.amount))} ${ASSET_LABELS[e.asset]}. ${time(e.createdAt)}`}
    >
      <Well icon={ASSET_ICONS[e.asset]} tone={earned ? 'reward' : undefined} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={2} style={type.rowTitle}>
          {e.label}
        </Text>
        <Text numberOfLines={1} style={type.meta}>
          {time(e.createdAt)}
          {e.txHash ? ` · ${e.txHash.slice(0, 6)}…${e.txHash.slice(-4)}` : ''}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 1 }}>
        <Text style={type.number}>{amount}</Text>
        <Text style={[type.meta, { fontSize: 13 }]}>
          {word} {ASSET_LABELS[e.asset]}
        </Text>
      </View>
    </View>
  );
}

/** One transaction on the Demo Chain: what happened, its block and hash. */
function TxRow({ x }: { x: ChainTx }) {
  const type = useVaultType();
  return (
    <View
      style={{
        minHeight: 72,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingVertical: 12,
      }}
      accessible
      accessibilityLabel={`${x.summary}. Block ${x.block}. ${time(x.createdAt)}`}
    >
      <Well icon="list" />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={2} style={type.rowTitle}>
          {x.summary}
        </Text>
        <Text numberOfLines={1} style={type.meta}>
          Block {x.block} · {shortHash(x.hash)} · {time(x.createdAt)}
        </Text>
      </View>
    </View>
  );
}

/** Rewards and spending (the ledger), and every transaction on the Demo Chain, grouped by day. */
export default function HistoryScreen() {
  const type = useVaultType();
  const [tab, setTab] = useState<'rewards' | 'chain'>('rewards');
  // Read once per mount: "Today" and "Yesterday" are judged against the moment the page opened.
  const [now] = useState(() => Date.now());
  const ledger = useLedger();
  const txs = useTxs();
  const q = tab === 'rewards' ? ledger : txs;
  const ledgerItems = flattenPages(ledger.data);
  const txItems = flattenPages(txs.data);
  const count = tab === 'rewards' ? ledgerItems.length : txItems.length;

  const days: { key: string; title: string; rows: ReactNode[] }[] =
    tab === 'rewards'
      ? byDay(ledgerItems, now).map((g) => ({
          key: g.key,
          title: g.title,
          rows: g.items.map((e) => <LedgerRow key={e.id} e={e} />),
        }))
      : byDay(txItems, now).map((g) => ({
          key: g.key,
          title: g.title,
          rows: g.items.map((x) => <TxRow key={x.hash} x={x} />),
        }));

  return (
    <FrostPage scene="market" title="History" onRefresh={refreshVault} titleIcon="clock" fallback="/vault" contentStyle={{ gap: 30 }}>
      <View style={{ gap: 16 }}>
        <NeuSegment
          accessibilityLabel="History"
          options={[
            { key: 'rewards', label: 'Rewards and spending' },
            { key: 'chain', label: 'Chain transactions' },
          ]}
          value={tab}
          onChange={setTab}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <DemoChainPill />
          <Text style={[type.meta, { flex: 1 }]}>
            {tab === 'chain'
              ? 'A simulated chain for this preview: real hashes and blocks, no real tokens.'
              : 'Demo tokens earned and spent in this preview. No real money.'}
          </Text>
        </View>
      </View>

      {q.isLoading ? (
        <SkeletonOut style={{ gap: 18 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading your history">
          <Skeleton height={22} radius={8} width="30%" />
          <Skeleton height={52} radius={14} />
          <Skeleton height={52} radius={14} />
          <Skeleton height={52} radius={14} />
          <Skeleton height={52} radius={14} />
        </SkeletonOut>
      ) : q.isError ? (
        <ErrorState
          error={q.error}
          onRetry={() => void q.refetch()}
          title="Couldn't load your history"
        />
      ) : !count ? (
        <Enter>
          <View style={{ alignItems: 'center', gap: 12, paddingVertical: 48 }}>
            <Well icon="clock" size={64} />
            <Text
              accessibilityRole="header"
              style={[type.pageTitle, { fontSize: 22, lineHeight: 28 }]}
            >
              Nothing yet
            </Text>
            <Text style={[type.body, { textAlign: 'center', maxWidth: 300 }]}>
              {tab === 'rewards'
                ? 'Rewards from verified workouts and anything you spend appear here.'
                : 'Every transfer, purchase and reward on the Demo Chain appears here.'}
            </Text>
          </View>
        </Enter>
      ) : (
        <>
          {days.map((d, i) => (
            <Enter key={`${tab}-${d.key}`} index={i}>
              <Section title={d.title} style={{ gap: 4 }}>
                <OpenList>{d.rows}</OpenList>
              </Section>
            </Enter>
          ))}
          {q.hasNextPage ? (
            <NeuButton
              label={q.isFetchingNextPage ? 'Loading earlier…' : 'Show earlier'}
              icon="clock"
              height={50}
              disabled={q.isFetchingNextPage}
              onPress={() => void q.fetchNextPage()}
            />
          ) : (
            <Text style={[type.meta, { textAlign: 'center' }]}>That is everything so far.</Text>
          )}
        </>
      )}
    </FrostPage>
  );
}
