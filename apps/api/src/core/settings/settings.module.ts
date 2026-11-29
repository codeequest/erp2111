import { Global, Module } from '@nestjs/common';
import { PdfService } from '../../common/pdf/pdf.service';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { SequenceService } from './sequence.service';

/**
 * Global: any module can inject SettingsService (company details),
 * SequenceService (document numbers) and PdfService (the PDF template)
 * without importing this module.
 */
@Global()
@Module({
  controllers: [SettingsController],
  providers: [SettingsService, SequenceService, PdfService],
  exports: [SettingsService, SequenceService, PdfService],
})
export class SettingsModule {}
