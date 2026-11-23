import { Global, Module } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PdfService } from './pdf.service';
import { SequenceService } from './sequence.service';

/**
 * Cross-cutting services injectable in every module without importing anything:
 *   SequenceService (sequence.service.ts), AuditService (../audit/audit.service.ts),
 *   PdfService (pdf.service.ts).
 * @Global: importing it once anywhere (SettingsModule does) makes the exports global,
 * so app.module.ts did not need to change.
 */
@Global()
@Module({
  providers: [SequenceService, AuditService, PdfService],
  exports: [SequenceService, AuditService, PdfService],
})
export class CoreServicesModule {}
