import { Controller, Get, Inject, Param } from '@nestjs/common';
import type { Database } from '@missal/db';
import { QR_TOKEN_PATTERN, type QrResolveResponse } from '@missal/domain';
import { sql } from 'drizzle-orm';
import { Public } from '../../core/context/decorators';
import { APP_DB } from '../../core/database/tokens';
import { ApiException } from '../../core/errors/api-exception';

/**
 * QR-Scan ohne Anmeldung: verrät nur, zu welcher Schule das Gerät gehört
 * (für die Fundseite). Alles Weitere gibt es nur angemeldet über
 * GET /api/school/devices/by-qr/:token.
 */
@Controller('qr')
export class QrController {
  constructor(@Inject(APP_DB) private readonly db: Database) {}

  @Get(':token')
  @Public()
  async resolve(@Param('token') token: string): Promise<QrResolveResponse> {
    if (!QR_TOKEN_PATTERN.test(token)) throw new ApiException('NOT_FOUND');
    const result = await this.db.execute<{
      school_id: string;
      school_name: string;
    }>(sql`select school_id, school_name from resolve_qr_token(${token})`);
    const row = result.rows[0];
    if (!row) throw new ApiException('NOT_FOUND');
    return { schoolId: row.school_id, schoolName: row.school_name };
  }
}
