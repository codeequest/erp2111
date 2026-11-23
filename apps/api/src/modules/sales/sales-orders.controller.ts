import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { PdfService } from '../../core/services/pdf.service';
import {
  ConfirmOrderDto,
  CreateQuotationDto,
  ListOrdersQueryDto,
  PdfQueryDto,
  ProductOptionsQueryDto,
  UpdateQuotationDto,
} from './dto/sales.dto';
import { SalesOrdersService } from './sales-orders.service';

@ApiTags('Sales · Quotations & orders')
@ApiBearerAuth()
@Controller('sales/orders')
export class SalesOrdersController {
  constructor(private readonly orders: SalesOrdersService) {}

  @Get()
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'List quotations and sales orders' })
  findAll(@Query() query: ListOrdersQueryDto) {
    return this.orders.findAll(query);
  }

  // Declared before ':id'.
  @Get('lookups')
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'Warehouses and settings for the quotation form' })
  lookups() {
    return this.orders.lookups();
  }

  @Get('product-options')
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'Search sellable products (units, default prices, tax, stock)' })
  productOptions(@Query() query: ProductOptionsQueryDto) {
    return this.orders.productOptions(query);
  }

  @Get(':id')
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'Get a quotation / order with lines and deliveries' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.orders.findOne(id, user);
  }

  @Post()
  @RequirePermissions('sales.order.write')
  @ApiOperation({ summary: 'Create a quotation' })
  create(@Body() dto: CreateQuotationDto, @CurrentUser() user: RequestUser) {
    return this.orders.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('sales.order.write')
  @ApiOperation({ summary: 'Update a quotation (lines replace all lines)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateQuotationDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.orders.update(id, dto, user);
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
    return this.orders.confirm(id, dto ?? {}, user);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('sales.order.confirm')
  @ApiOperation({ summary: 'Cancel a quotation, or an order without delivery' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.orders.cancel(id, user);
  }

  @Get(':id/pdf')
  @RequirePermissions('sales.order.read')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download the quotation / order PDF' })
  async getPdf(@Param('id', ParseUUIDPipe) id: string, @Query() q: PdfQueryDto, @Res() res: Response) {
    const { buffer, filename } = await this.orders.pdfFile(id, q.lang ?? 'en');
    PdfService.send(res, buffer, filename);
  }
}
