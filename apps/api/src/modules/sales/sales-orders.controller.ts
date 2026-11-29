import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestUser } from '../../common/types/request-user';
import { PdfService } from '../../common/pdf/pdf.service';
import { SalesOrdersService } from './sales-orders.service';
import { renderSalesPdf } from './sales-pdf';
import {
  CancelOrderDto,
  ConfirmOrderDto,
  ProductOptionsQueryDto,
  SalesOrderDto,
  SalesOrderQueryDto,
} from './dto/sales.dto';

@ApiTags('Sales · Quotations & orders')
@Controller('sales/orders')
export class SalesOrdersController {
  constructor(
    private readonly orders: SalesOrdersService,
    private readonly pdf: PdfService,
  ) {}

  @Get()
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'List quotations and sales orders' })
  findAll(@Query() query: SalesOrderQueryDto, @CurrentUser() user: RequestUser) {
    return this.orders.findAll(query, user);
  }

  // Declared before ':id' so these paths are not taken for an id.
  @Get('form-options')
  @RequirePermissions('sales.order.write')
  @ApiOperation({ summary: 'Warehouses, tax rates and currency for the quotation form' })
  formOptions() {
    return this.orders.formOptions();
  }

  @Get('product-options')
  @RequirePermissions('sales.order.write')
  @ApiOperation({ summary: 'Products for the order line picker (prices per unit, stock)' })
  productOptions(@Query() query: ProductOptionsQueryDto, @CurrentUser() user: RequestUser) {
    return this.orders.productOptions(query, user);
  }

  @Get(':id')
  @RequirePermissions('sales.order.read')
  @ApiOperation({
    summary: 'Get a quotation / order with lines (margins with inventory.cost.view)',
  })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.orders.findOne(id, user);
  }

  @Post()
  @RequirePermissions('sales.order.write')
  @ApiOperation({ summary: 'Create a quotation' })
  create(@Body() dto: SalesOrderDto, @CurrentUser() user: RequestUser) {
    return this.orders.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('sales.order.write')
  @ApiOperation({ summary: 'Update a quotation (replaces its lines)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SalesOrderDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.orders.update(id, dto, user);
  }

  @Get(':id/confirm-check')
  @RequirePermissions('sales.order.confirm')
  @ApiOperation({ summary: 'Preview the stock and credit checks of a confirmation' })
  confirmCheck(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.orders.confirmCheck(id, user);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @RequirePermissions('sales.order.confirm')
  @ApiOperation({ summary: 'Confirm: quotation → sales order (stock + credit checks)' })
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmOrderDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.orders.confirm(id, dto, user);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('sales.order.confirm')
  @ApiOperation({ summary: 'Cancel a quotation or an undelivered, uninvoiced sales order' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelOrderDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.orders.cancel(id, dto, user);
  }

  @Get(':id/pdf')
  @RequirePermissions('sales.order.read')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download the quotation / order PDF' })
  async getPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    const order = await this.orders.findOne(id, user);
    const buffer = await renderSalesPdf(this.pdf, order);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${order.number}.pdf"`);
    res.send(buffer);
  }
}
