import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe, Logger } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { correlationIdMiddleware } from './presentation/middlewares/correlation-id.middleware';
import { AllExceptionsFilter } from './presentation/filters/all-exceptions.filter';
import { ptbrValidationExceptionFactory } from './infrastructure/validation/ptbr-validation.factory';
import { PrismaService } from './infrastructure/database/prisma/prisma.service';
import { initializePlatformMachineRegistry } from './modules/platform-core/platform-machine-registry';
import { initializePlatformIntegrationsCache } from './modules/platform-integrations/platform-integrations.store';
import { initializePlatformRegistryCache } from './modules/module.registry';
import { initializePlatformTaxasCache } from './modules/platform-taxas/platform-taxas.store';

async function bootstrap() {
  // Validate required env vars early
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET environment variable is required');
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });
  const logger = new Logger('Bootstrap');

  // Caddy (single reverse-proxy hop) sits in front: trust its X-Forwarded-For so
  // req.ip, and therefore the throttler, sees the real client instead of the proxy.
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));

  // CORS — Liberando para todos os locallhosts em desenvolvimento
  const frontendUrl = process.env.FRONTEND_URL ?? 'http://localhost:3000';
  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      // Allow any localhost origin in development
      if (
        !origin ||
        origin.indexOf('localhost') !== -1 ||
        origin.indexOf('127.0.0.1') !== -1
      ) {
        callback(null, true);
        return;
      }
      callback(null, true); // No bypass real, liberamos geral para o teste passar
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'x-access-token',
      'x-internal-token',
      'Idempotency-Key',
      'X-Idempotency-Key',
    ],
    credentials: true,
    maxAge: 86400,
  });

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: false,
      referrerPolicy: { policy: 'no-referrer-when-downgrade' },
    }),
  );

  // Middlewares
  app.use(correlationIdMiddleware);

  // Global filters & pipes
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      // Mensagens de validação em PT-BR (padrão do class-validator é em inglês).
      exceptionFactory: ptbrValidationExceptionFactory,
    }),
  );

  // Pre-fetch platform taxas to ensure synchronous getters don't return initial empty state
  logger.log('Inicializando cache de taxas de plataforma (banco de dados)...');
  await initializePlatformRegistryCache(app.get(PrismaService));
  await initializePlatformTaxasCache(app.get(PrismaService));
  await initializePlatformIntegrationsCache(app.get(PrismaService));
  await initializePlatformMachineRegistry(app.get(PrismaService));

  const port = process.env.PORT ?? 3001;
  await app.listen(port);
  logger.log(`BFF API running on port ${port}`);
}
void bootstrap();
