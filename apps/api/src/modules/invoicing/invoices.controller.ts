import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { PdfService } from '../../core/services/pdf.service';
import {
  CreateCreditNoteDto,
  CreateInvoiceDto,
  InvoicePdfQueryDto,
  InvoiceSearchQueryDto,
  ListInvoicesQueryDto,
  UpdateInvoiceDto,
} from './dto/invoices.dto';
import { InvoiceService } from './invoices.service';

/** Customer invoices and credit notes (T10). Contract: packages/shared/src/invoicing.ts */
@ApiTags('Invoicing · Customer invoices')
@ApiBearerAuth()
@Controller('invoicing/invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoiceService) {}

  @Get()
  @RequirePermissions('invoicing.invoice.read')
  @ApiOperation({ summary: 'List customer invoices and credit notes' })
  findAll(@Query() query: ListInvoicesQueryDto) {
    return this.invoices.findAll(query);
  }

  // Declared before ':id'.
  @Get('lookups')
  @RequirePermissions('invoicing.invoice.read')
  @ApiOperation({ summary: 'Currency and tax rates for the invoice form' })
  lookups() {
    return this.invoices.lookups();
  }

  @Get('customer-options')
  @RequirePermissions('invoicing.invoice.read')
  @ApiOperation({ summary: 'Search active customers' })
  customerOptions(@Query() q: InvoiceSearchQueryDto) {
    return this.invoices.customerOptions(q);
  }

  @Get('product-options')
  @RequirePermissions('invoicing.invoice.read')
  @ApiOperation({ summary: 'Search active products (price, tax)' })
  productOptions(@Query() q: InvoiceSearchQueryDto) {
    return this.invoices.productOptions(q);
  }

  @Get('invoiceable-orders')
  @RequirePermissions('invoicing.invoice.read')
  @ApiOperation({ summary: 'Confirmed sales orders, with the number of lines left to invoice' })
  invoiceableOrders(@Query() q: InvoiceSearchQueryDto) {
    return this.invoices.invoiceableOrders(q);
  }

  @Get('invoiceable/:salesOrderId')
  @RequirePermissions('invoicing.invoice.read')
  @ApiOperation({ summary: 'Delivered / invoiced / invoiceable quantities of a sales order' })
  invoiceable(@Param('salesOrderId', ParseUUIDPipe) salesOrderId: string) {
    return this.invoices.invoiceable(salesOrderId);
  }

  @Get(':id')
  @RequirePermissions('invoicing.invoice.read')
  @ApiOperation({ summary: 'Get an invoice with lines and payments' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.invoices.findOne(id, user);
  }

  @Post()
  @RequirePermissions('invoicing.invoice.write')
  @ApiOperation({ summary: 'Create a draft invoice (manually or from a sales order)' })
  create(@Body() dto: CreateInvoiceDto, @CurrentUser() user: RequestUser) {
    return this.invoices.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('invoicing.invoice.write')
  @ApiOperation({ summary: 'Update a draft invoice (lines replace all lines)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateInvoiceDto, @CurrentUser() user: RequestUser) {
    return this.invoices.update(id, dto, user);
  }

  @Post(':id/post')
  @HttpCode(200)
  @RequirePermissions('invoicing.invoice.post')
  @ApiOperation({ summary: 'Post an invoice (assigns number, becomes immutable)' })
  post(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.invoices.post(id, user);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('invoicing.invoice.post')
  @ApiOperation({ summary: 'Cancel a draft, or a posted invoice without payment nor credit note' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.invoices.cancel(id, user);
  }

  @Post(':id/credit-note')
  @RequirePermissions('invoicing.invoice.post')
  @ApiOperation({ summary: 'Create a draft credit note correcting a posted invoice (whole or chosen lines)' })
  creditNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateCreditNoteDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.invoices.creditNoteFromInvoice(id, dto ?? {}, user);
  }

  @Get(':id/pdf')
  @RequirePermissions('invoicing.invoice.read')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download the invoice PDF' })
  async getPdf(@Param('id', ParseUUIDPipe) id: string, @Query() q: InvoicePdfQueryDto, @Res() res: Response) {
    const { buffer, filename } = await this.invoices.pdfFile(id, q.lang ?? 'en');
    PdfService.send(res, buffer, filename);
  }
}
