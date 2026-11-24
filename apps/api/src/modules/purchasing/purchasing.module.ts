import { Module } from '@nestjs/common';
import { SuppliersController } from './suppliers.controller';
import { PurchaseOrdersController } from './purchase-orders.controller';
import { GoodsReceiptsController } from './goods-receipts.controller';
import { PurchasingService } from './purchasing.service';
import { SuppliersService } from './suppliers.service';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PoSuggestionsService } from './po-suggestions.service';

@Module({
  controllers: [SuppliersController, PurchaseOrdersController, GoodsReceiptsController],
  providers: [PurchasingService, SuppliersService, PurchaseOrdersService, PoSuggestionsService],
  exports: [PurchasingService, SuppliersService, PurchaseOrdersService],
})
export class PurchasingModule {}
