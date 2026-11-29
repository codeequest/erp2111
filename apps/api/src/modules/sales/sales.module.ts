import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { SalesOrdersController } from './sales-orders.controller';
import { DeliveriesController } from './deliveries.controller';
import { ReturnsController } from './returns.controller';
import { SalesService } from './sales.service';
import { CustomersService } from './customers.service';
import { SalesOrdersService } from './sales-orders.service';
import { DeliveriesService } from './deliveries.service';
import { ReturnsService } from './returns.service';
import { InventoryModule } from '../inventory/inventory.module';
import { InvoicingModule } from '../invoicing/invoicing.module';

@Module({
  /** StockService (stock OUT / IN) and InvoiceService.createCreditNote (returns). Neither imports SalesModule. */
  imports: [InventoryModule, InvoicingModule],
  controllers: [
    CustomersController,
    SalesOrdersController,
    DeliveriesController,
    ReturnsController,
  ],
  providers: [SalesService, CustomersService, SalesOrdersService, DeliveriesService, ReturnsService],
  exports: [SalesService, CustomersService, SalesOrdersService],
})
export class SalesModule {}
