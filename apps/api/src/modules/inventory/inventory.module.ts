import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller';
import { CategoriesController } from './categories.controller';
import { UnitsController } from './units.controller';
import { WarehousesController } from './warehouses.controller';
import { StockController } from './stock.controller';
import { InventoryService } from './inventory.service';
import { ProductsService } from './products.service';
import { CatalogService } from './catalog.service';
import { ProductBulkService } from './product-bulk.service';
import { ProductHistoryService } from './product-history.service';
import { ProductTransferService } from './product-transfer.service';
import { ProductImagesController } from './product-images.controller';
import { PriceListsController } from './price-lists.controller';
import { PriceListsService } from './price-lists.service';
import { UnitConversionsController } from './unit-conversions.controller';
import { UnitConversionsService } from './unit-conversions.service';
import { WarehousesService } from './warehouses.service';
import { StockService } from './stock.service';
import { StockQueryService } from './stock-query.service';
import { StockOperationsService } from './stock-operations.service';

@Module({
  controllers: [
    ProductsController,
    ProductImagesController,
    PriceListsController,
    CategoriesController,
    UnitsController,
    UnitConversionsController,
    WarehousesController,
    StockController,
  ],
  providers: [
    InventoryService,
    ProductsService,
    CatalogService,
    ProductBulkService,
    ProductHistoryService,
    ProductTransferService,
    PriceListsService,
    UnitConversionsService,
    WarehousesService,
    StockService,
    StockQueryService,
    StockOperationsService,
  ],
  exports: [
    InventoryService,
    ProductsService,
    CatalogService,
    UnitConversionsService,
    WarehousesService,
    StockService,
  ],
})
export class InventoryModule {}
