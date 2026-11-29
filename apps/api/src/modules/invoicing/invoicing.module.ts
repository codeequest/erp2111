import { Module } from '@nestjs/common';
import { InvoicesController } from './invoices.controller';
import { BillsController } from './bills.controller';
import { PaymentsController } from './payments.controller';
import { InvoicingService } from './invoicing.service';
import { BillsService } from './bills.service';
import { InvoiceService } from './invoices.service';
import { PaymentsService } from './payments.service';

@Module({
  controllers: [InvoicesController, BillsController, PaymentsController],
  providers: [InvoicingService, BillsService, InvoiceService, PaymentsService],
  /** InvoiceService.createCreditNote is used by sales returns (T9). */
  exports: [InvoicingService, InvoiceService, BillsService],
})
export class InvoicingModule {}
