import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { env } from '../config/env';
import { createDb, type Database } from './client';

export const DB = Symbol('DB');
export const InjectDb = () => Inject(DB);

let closeDb: (() => Promise<void>) | undefined;

@Global()
@Module({
  providers: [
    {
      provide: DB,
      useFactory: (): Database => {
        const { db, close } = createDb(env().DATABASE_URL);
        closeDb = close;
        return db;
      },
    },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  async onApplicationShutdown() {
    await closeDb?.();
  }
}

export type { Database };
