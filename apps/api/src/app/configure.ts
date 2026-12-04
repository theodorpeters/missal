import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { ApiExceptionFilter } from '../core/errors/api-exception.filter';

/**
 * Gemeinsame Einstellungen für Server und Tests.
 * Web-App und API laufen unter einer Adresse, daher kein CORS (ADR 0002).
 */
export function configureApp(app: NestExpressApplication): void {
  app.setGlobalPrefix('api');
  // Hinter einem Reverse-Proxy: echte Client-IP für das Rate-Limiting.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
      hsts: { maxAge: 31536000, includeSubDomains: true },
    }),
  );
  app.use(
    (req: Request & { id?: string }, res: Response, next: NextFunction) => {
      req.id = randomUUID();
      res.setHeader('x-request-id', req.id);
      res.setHeader('cache-control', 'no-store');
      next();
    },
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();
}
