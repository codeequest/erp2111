import { Module } from '@nestjs/common';
import { CoreServicesModule } from '../services/core-services.module';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

@Module({
  // CoreServicesModule is @Global: importing it here once makes SequenceService,
  // AuditService and PdfService injectable in every module.
  imports: [CoreServicesModule],
  controllers: [SettingsController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
