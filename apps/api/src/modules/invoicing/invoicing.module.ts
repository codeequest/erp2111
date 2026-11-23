import { Module } from '@nestjs/common';
import { InvoicesController } from './invoices.controller';
import { BillsController } from './bills.controller';
import { PaymentsController } from './payments.controller';
import { InvoicingService } from './invoicing.service';
import { InvoiceService } from './invoices.service';

@Module({
  controllers: [InvoicesController, BillsController, PaymentsController],
  providers: [InvoicingService, InvoiceService],
  /** InvoiceService.createCreditNote is used by sales returns (T9). */
  exports: [InvoicingService, InvoiceService],
})
export class InvoicingModule {}
