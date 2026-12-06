import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import { env } from './config/env';
import { appOptions, configureApp, createAdapter } from './setup';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, createAdapter(), appOptions);
  await configureApp(app);
  await app.listen({ port: env().PORT, host: '0.0.0.0' });
  Logger.log(`FitCraft API listening on :${env().PORT}`, 'Bootstrap');
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
