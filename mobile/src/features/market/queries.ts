import type {
  BuyInput,
  FtcHome,
  MarketHome,
  ModelsQuery,
  OrderInput,
  PurchaseKind,
  PurchaseQuote,
  PurchaseReceipt,
  ShopCategory,
  ShopProduct,
  ShopProductDetail,
  SneakerModel,
  SneakerModelDetail,
  WinnerKind,
  WinnersFeed,
} from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';

/**
 * The Marketplace (Home → third dot): the FitCraft sneaker collection,
 * Buy $FTC, Winners & Earners and the Fitness Shop. All purchases run on the
 * demo chain; nothing is charged and nothing is shipped.
 */
export const marketKeys = {
  all: ['market'] as const,
  home: ['market', 'home'] as const,
  models: (q: Partial<ModelsQuery>) => ['market', 'models', q] as const,
  model: (slug: string) => ['market', 'model', slug] as const,
  quote: (kind: PurchaseKind, id: string, qty: number) => ['market', 'quote', kind, id, qty] as const,
  ftc: ['market', 'ftc'] as const,
  winners: (kind: WinnerKind) => ['market', 'winners', kind] as const,
  products: (category: ShopCategory | null) => ['market', 'products', category] as const,
  product: (slug: string) => ['market', 'product', slug] as const,
};

export function useMarketHome() {
  return useQuery({ queryKey: marketKeys.home, queryFn: () => api.get<MarketHome>('/market/home') });
}

export function useModels(q: Partial<ModelsQuery>) {
  return useQuery({ queryKey: marketKeys.models(q), queryFn: () => api.get<SneakerModel[]>('/market/models', q) });
}

export function useModel(slug: string) {
  return useQuery({ queryKey: marketKeys.model(slug), queryFn: () => api.get<SneakerModelDetail>(`/market/models/${slug}`), enabled: !!slug });
}

export function useFtcHome() {
  return useQuery({ queryKey: marketKeys.ftc, queryFn: () => api.get<FtcHome>('/market/ftc') });
}

export function useWinners(kind: WinnerKind) {
  return useQuery({ queryKey: marketKeys.winners(kind), queryFn: () => api.get<WinnersFeed>('/market/winners', { kind }) });
}

export function useProducts(category: ShopCategory | null) {
  return useQuery({ queryKey: marketKeys.products(category), queryFn: () => api.get<ShopProduct[]>('/market/products', category ? { category } : undefined) });
}

export function useProduct(slug: string) {
  return useQuery({ queryKey: marketKeys.product(slug), queryFn: () => api.get<ShopProductDetail>(`/market/products/${slug}`), enabled: !!slug });
}

/** Where each kind of purchase is quoted and bought. */
function paths(kind: PurchaseKind, id: string) {
  switch (kind) {
    case 'model':
      return { quote: `/market/models/${id}/quote`, buy: `/market/models/${id}/buy` };
    case 'listing':
      return { quote: `/market/listings/${id}/quote`, buy: `/market/listings/${id}/buy` };
    case 'pack':
      return { quote: `/market/ftc/${id}/quote`, buy: `/market/ftc/${id}/buy` };
    case 'product':
      return { quote: `/market/products/${id}/quote`, buy: `/market/products/${id}/order` };
  }
}

/** Review purchase: price, fee, total and your balance after. */
export function useQuote(kind: PurchaseKind, id: string, qty = 1) {
  return useQuery({
    queryKey: marketKeys.quote(kind, id, qty),
    queryFn: () => api.get<PurchaseQuote>(paths(kind, id).quote, kind === 'product' ? { qty } : undefined),
    enabled: !!id,
  });
}

export function usePurchase(kind: PurchaseKind, id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: BuyInput & Partial<Pick<OrderInput, 'qty'>>) => api.post<PurchaseReceipt>(paths(kind, id).buy, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: marketKeys.all });
      void qc.invalidateQueries({ queryKey: ['vault'] });
    },
  });
}
