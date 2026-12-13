import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import type { NestExpressApplication } from '@nestjs/platform-express';

async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // One GFP / InBody attachment per request, 2 MiB binary + base64 overhead.
  app.useBodyParser('json', { limit: '3mb' });
  // Dev only: allow the Next.js skeleton on another port.
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000' });
  app.enableShutdownHooks();
  return app;
}

let cachedHandler: ((req: any, res: any) => void) | undefined;

export default async function handler(req: any, res: any) {
  if (!cachedHandler) {
    const app = await createApp();
    await app.init();
    cachedHandler = app.getHttpAdapter().getInstance();
  }
  return cachedHandler!(req, res);
}

if (!process.env.VERCEL) {
  createApp().then((app) => app.listen(Number(process.env.PORT ?? 3001)));
}
