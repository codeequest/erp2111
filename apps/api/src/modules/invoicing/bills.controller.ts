import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { BillProductSearchQueryDto, CreateBillDto, ListBillsQueryDto, UpdateBillDto } from './bills.dto';
import { BillsService } from './bills.service';

@ApiTags('Invoicing · Supplier bills')
@ApiBearerAuth()
@Controller('invoicing/bills')
export class BillsController {
  constructor(private readonly bills: BillsService) {}

  @Get()
  @RequirePermissions('invoicing.bill.read')
  @ApiOperation({ summary: 'List supplier bills (status, supplier, PO, dates, number)' })
  findAll(@Query() query: ListBillsQueryDto) {
    return this.bills.list(query);
  }

  // Static routes are declared before ':id'.
  @Get('lookups')
  @RequirePermissions('invoicing.bill.write')
  @ApiOperation({ summary: 'Active suppliers, tax rates and billable purchase orders' })
  lookups() {
    return this.bills.lookups();
  }

  @Get('products')
  @RequirePermissions('invoicing.bill.write')
  @ApiOperation({ summary: 'Search active products for a manual bill line' })
  products(@Query() query: BillProductSearchQueryDto) {
    return this.bills.productOptions(query.search);
  }

  @Get('from-po/:purchaseOrderId')
  @RequirePermissions('invoicing.bill.write')
  @ApiOperation({ summary: 'Proposed bill lines for a PO (received - already billed)' })
  fromPo(@Param('purchaseOrderId', ParseUUIDPipe) purchaseOrderId: string) {
    return this.bills.prefillFromPo(purchaseOrderId);
  }

  @Get(':id')
  @RequirePermissions('invoicing.bill.read')
  @ApiOperation({ summary: 'Get a supplier bill (with the three-way match of its PO)' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.bills.get(id);
  }

  @Post()
  @RequirePermissions('invoicing.bill.write')
  @ApiOperation({ summary: 'Create a supplier bill (manually or from a PO)' })
  create(@Body() dto: CreateBillDto, @CurrentUser() user: RequestUser) {
    return this.bills.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('invoicing.bill.write')
  @ApiOperation({ summary: 'Update a draft supplier bill (lines replace all lines)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBillDto, @CurrentUser() user: RequestUser) {
    return this.bills.update(id, dto, user);
  }

  @Post(':id/post')
  @HttpCode(200)
  @RequirePermissions('invoicing.bill.write')
  @ApiOperation({ summary: 'Post a supplier bill (assigns the number, becomes immutable)' })
  post(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.bills.post(id, user);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('invoicing.bill.write')
  @ApiOperation({ summary: 'Cancel a supplier bill (only without payment)' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.bills.cancel(id, user);
  }
}
