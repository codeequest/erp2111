import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { CreateGoodsReceiptDto, ListGoodsReceiptsQueryDto } from './dto/goods-receipts.dto';
import { GoodsReceiptsService } from './goods-receipts.service';

@ApiTags('Purchasing · Goods receipts')
@ApiBearerAuth()
@Controller('purchasing/receipts')
export class GoodsReceiptsController {
  constructor(private readonly receipts: GoodsReceiptsService) {}

  @Get()
  @RequirePermissions('purchasing.order.read')
  @ApiOperation({ summary: 'List goods receipts (PO, supplier, dates, number)' })
  findAll(@Query() query: ListGoodsReceiptsQueryDto) {
    return this.receipts.list(query);
  }

  // Static routes are declared before ':id'.
  @Get('three-way/:purchaseOrderId')
  @RequirePermissions('purchasing.order.read')
  @ApiOperation({ summary: 'Three-way match of a PO: ordered, received, billed per line' })
  threeWay(@Param('purchaseOrderId', ParseUUIDPipe) purchaseOrderId: string) {
    return this.receipts.threeWay(purchaseOrderId);
  }

  @Get(':id')
  @RequirePermissions('purchasing.order.read')
  @ApiOperation({ summary: 'Get a goods receipt' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.receipts.get(id);
  }

  @Post()
  @RequirePermissions('purchasing.receipt.create')
  @ApiOperation({ summary: 'Receive goods against a PO (stock IN, updates average cost)' })
  create(@Body() dto: CreateGoodsReceiptDto, @CurrentUser() user: RequestUser) {
    return this.receipts.create(dto, user);
  }
}
