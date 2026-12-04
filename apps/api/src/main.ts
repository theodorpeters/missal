import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureApp } from './app/configure';
import { AppModule } from './app/app.module';

async function bootstrap() {
  // Better Auth liest den Request-Body selbst; die Bibliothek fügt die Parser für
  // alle anderen Routen wieder hinzu.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });
  configureApp(app);
  const port = Number(process.env['API_PORT'] ?? 3000);
  await app.listen(port);

  // Nx wartet beim Start mit `nx serve` auf dieses Signal.
  if (process.env['NX_READY_SIGNAL_SOCKET']) {
    try {
      const load = new Function('s', 'return import(s)') as (
        s: string,
      ) => Promise<{ emitReadySignal(server: unknown): boolean }>;
      (await load('@nx/js/ready-signal')).emitReadySignal(app.getHttpServer());
    } catch {
      // @nx/js ist nicht installiert
    }
  }
  Logger.log(`Missal API läuft auf http://localhost:${port}/api`);
}

bootstrap();
