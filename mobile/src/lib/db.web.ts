/**
 * Web preview stand-in for the on-device SQLite database. Recordings and the
 * upload outbox only exist on phones, so every query returns nothing.
 */
const noopDb = {
  execSync: () => undefined,
  runSync: () => ({ changes: 0, lastInsertRowId: 0 }),
  getFirstSync: () => null,
  getAllSync: () => [],
  withTransactionSync: (fn: () => void) => fn(),
};

export function getDb() {
  return noopDb as unknown as import('expo-sqlite').SQLiteDatabase;
}
