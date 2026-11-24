import { Module } from '@nestjs/common';
import { InvoicesController } from './invoices.controller';
import { BillsController } from './bills.controller';
import { PaymentsController } from './payments.controller';
import { InvoicingService } from './invoicing.service';
import { BillsService } from './bills.service';

@Module({
  controllers: [InvoicesController, BillsController, PaymentsController],
  providers: [InvoicingService, BillsService],
  exports: [InvoicingService],
})
export class InvoicingModule {}
