import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

// Load apps/api/.env in local dev if present (Docker passes env vars directly).
try {
  process.loadEnvFile();
} catch {
  /* no .env file — fine */
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Everything lives under /api so nginx can route by path prefix.
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  console.log(`API listening on :${port}`);
}

void bootstrap();
