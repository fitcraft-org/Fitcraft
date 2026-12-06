import { useSyncExternalStore } from 'react';

import { outbox, type OutboxItem } from '@/lib/outbox';

export function useOutboxItems(): OutboxItem[] {
  return useSyncExternalStore(outbox.subscribe, outbox.getSnapshot, outbox.getSnapshot);
}

export function useOutboxItem(id: string | undefined): OutboxItem | undefined {
  const items = useOutboxItems();
  return id ? items.find((i) => i.id === id) : undefined;
}
