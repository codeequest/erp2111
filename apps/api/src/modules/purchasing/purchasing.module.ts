import { Module } from '@nestjs/common';
import { SuppliersController } from './suppliers.controller';
import { PurchaseOrdersController } from './purchase-orders.controller';
import { GoodsReceiptsController } from './goods-receipts.controller';
import { PurchasingService } from './purchasing.service';
import { SuppliersService } from './suppliers.service';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PoSuggestionsService } from './po-suggestions.service';
import { GoodsReceiptsService } from './goods-receipts.service';
import { InventoryModule } from '../inventory/inventory.module';

@Module({
  imports: [InventoryModule],
  controllers: [SuppliersController, PurchaseOrdersController, GoodsReceiptsController],
  providers: [PurchasingService, SuppliersService, PurchaseOrdersService, PoSuggestionsService, GoodsReceiptsService],
  exports: [PurchasingService, SuppliersService, PurchaseOrdersService],
})
export class PurchasingModule {}
