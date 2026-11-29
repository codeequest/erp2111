import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { SalesOrdersController } from './sales-orders.controller';
import { DeliveriesController } from './deliveries.controller';
import { ReturnsController } from './returns.controller';
import { SalesService } from './sales.service';
import { CustomersService } from './customers.service';
import { SalesOrdersService } from './sales-orders.service';

@Module({
  controllers: [
    CustomersController,
    SalesOrdersController,
    DeliveriesController,
    ReturnsController,
  ],
  providers: [SalesService, CustomersService, SalesOrdersService],
  exports: [SalesService, CustomersService, SalesOrdersService],
})
export class SalesModule {}
