import type {
  ActivityEarning,
  ChainTx,
  CraftianStatus,
  ItemKind,
  LedgerEntry,
  Marathon,
  MarathonStanding,
  MarketListing,
  Page,
  ProjenationQuote,
  Proposal,
  SendTokensInput,
  ShopItem,
  Sneaker,
  SneakerClass,
  VaultSummary,
} from '@fitcraft/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';

export type SneakerDetail = Sneaker & { history: ChainTx[]; owner: { handle: string; displayName: string } };
export type MarathonDetail = Marathon & { standings: MarathonStanding[] };

const k = {
  all: ['vault'] as const,
  summary: ['vault', 'summary'] as const,
  sneakers: ['vault', 'sneakers'] as const,
  sneaker: (id: string) => ['vault', 'sneaker', id] as const,
  market: (f: object) => ['vault', 'market', f] as const,
  quote: (a: string, b: string) => ['vault', 'quote', a, b] as const,
  shop: ['vault', 'shop'] as const,
  craftian: ['vault', 'craftian'] as const,
  proposals: ['vault', 'proposals'] as const,
  marathons: ['vault', 'marathons'] as const,
  marathon: (id: string) => ['vault', 'marathon', id] as const,
  ledger: ['vault', 'ledger'] as const,
  txs: ['vault', 'txs'] as const,
  earning: (activityId: string) => ['vault', 'earning', activityId] as const,
};

/** Pull to refresh on any Vault screen: refetches every Vault query that is on screen. */
export const refreshVault = () => queryClient.invalidateQueries({ queryKey: k.all });

/** Any Vault change can move balances, sneakers and history, so refresh them all (and the feed, for Vault posts). */
function useInvalidateVault() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: k.all });
    void qc.invalidateQueries({ queryKey: ['feed'] });
  };
}

function useVaultMutation<TVars, TData>(fn: (v: TVars) => Promise<TData>) {
  const refresh = useInvalidateVault();
  return useMutation({ mutationFn: fn, onSuccess: refresh });
}

export function useVault() {
  return useQuery({ queryKey: k.summary, queryFn: () => api.get<VaultSummary>('/vault') });
}

export function useSneakers() {
  return useQuery({ queryKey: k.sneakers, queryFn: () => api.get<Sneaker[]>('/vault/sneakers') });
}

export function useSneaker(id: string) {
  return useQuery({ queryKey: k.sneaker(id), queryFn: () => api.get<SneakerDetail>(`/vault/sneakers/${id}`) });
}

export function useMarket(f: { rarity?: string; class?: string; sort?: string; mine?: boolean }) {
  return useQuery({ queryKey: k.market(f), queryFn: () => api.get<MarketListing[]>('/vault/market', { ...f, mine: f.mine ? 'true' : undefined }) });
}

export function useProjenationQuote(a: string | null, b: string | null) {
  return useQuery({
    queryKey: k.quote(a ?? '', b ?? ''),
    queryFn: () => api.get<ProjenationQuote>('/vault/projenation/quote', { a: a!, b: b! }),
    enabled: !!a && !!b && a !== b,
  });
}

export function useShop() {
  return useQuery({ queryKey: k.shop, queryFn: () => api.get<ShopItem[]>('/vault/shop'), staleTime: 60 * 60_000 });
}

export function useCraftian() {
  return useQuery({ queryKey: k.craftian, queryFn: () => api.get<CraftianStatus>('/vault/craftian') });
}

export function useProposals() {
  return useQuery({ queryKey: k.proposals, queryFn: () => api.get<Proposal[]>('/vault/proposals') });
}

export function useMarathons() {
  return useQuery({ queryKey: k.marathons, queryFn: () => api.get<Marathon[]>('/vault/marathons') });
}

export function useMarathon(id: string) {
  return useQuery({ queryKey: k.marathon(id), queryFn: () => api.get<MarathonDetail>(`/vault/marathons/${id}`) });
}

export function useLedger() {
  return useInfiniteQuery({
    queryKey: k.ledger,
    queryFn: ({ pageParam }: { pageParam: string | null }) => api.get<Page<LedgerEntry>>('/vault/ledger', { cursor: pageParam ?? undefined, limit: 30 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useTxs() {
  return useInfiniteQuery({
    queryKey: k.txs,
    queryFn: ({ pageParam }: { pageParam: string | null }) => api.get<Page<ChainTx>>('/vault/txs', { cursor: pageParam ?? undefined, limit: 30 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** What an activity earned. Polls briefly after saving, since rewards are written just after the activity. */
export function useActivityEarning(activityId: string | undefined) {
  return useQuery({
    queryKey: k.earning(activityId ?? ''),
    queryFn: () => api.get<ActivityEarning | null>(`/vault/earnings/${activityId}`),
    enabled: !!activityId,
    refetchInterval: (q) => (q.state.data === null && q.state.dataUpdateCount < 4 ? 1500 : false),
  });
}

export const useClaimStarter = () => useVaultMutation((cls: SneakerClass) => api.post<VaultSummary>('/vault/starter', { class: cls }));
export const useFaucet = () => useVaultMutation(() => api.post<VaultSummary>('/vault/faucet'));
export const useEquip = () => useVaultMutation((id: string) => api.post<Sneaker[]>(`/vault/sneakers/${id}/equip`));
export const useLevelUp = () => useVaultMutation((id: string) => api.post<SneakerDetail>(`/vault/sneakers/${id}/level-up`));
export const useRepair = () => useVaultMutation((v: { id: string; useKit: boolean }) => api.post<SneakerDetail>(`/vault/sneakers/${v.id}/repair`, { useKit: v.useKit }));
export const useListSneaker = () => useVaultMutation((v: { id: string; priceFtc: number }) => api.post<SneakerDetail>(`/vault/sneakers/${v.id}/list`, { priceFtc: v.priceFtc }));
export const useCancelListing = () => useVaultMutation((listingId: string) => api.delete(`/vault/market/${listingId}`));
export const useBuy = () => useVaultMutation((listingId: string) => api.post<SneakerDetail>(`/vault/market/${listingId}/buy`));
export const useProjenate = () =>
  useVaultMutation((v: { parentA: string; parentB: string; postToFeed: boolean }) => api.post<SneakerDetail>('/vault/projenation', v));
export const useBuyItem = () => useVaultMutation((v: { kind: ItemKind; qty?: number }) => api.post<VaultSummary>('/vault/shop/buy', { kind: v.kind, qty: v.qty ?? 1 }));
export const useUseItem = () => useVaultMutation((v: { kind: ItemKind; sneakerId?: string }) => api.post<VaultSummary>('/vault/items/use', v));
export const useSend = () => useVaultMutation((v: SendTokensInput) => api.post<VaultSummary>('/vault/send', v));
export const useStake = () => useVaultMutation((amount: number) => api.post<CraftianStatus>('/vault/stake', { amount }));
export const useUnstake = () => useVaultMutation((amount: number) => api.post<CraftianStatus>('/vault/unstake', { amount }));
export const useVote = () => useVaultMutation((v: { id: string; choice: number }) => api.post<Proposal[]>(`/vault/proposals/${v.id}/vote`, { choice: v.choice }));
export const useCreateProposal = () => useVaultMutation((v: { title: string; body: string; days: number }) => api.post<Proposal[]>('/vault/proposals', v));
export const useJoinMarathon = () => useVaultMutation((id: string) => api.post<Marathon>(`/vault/marathons/${id}/join`));
