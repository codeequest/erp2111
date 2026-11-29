import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { PdfService } from '../../core/services/pdf.service';
import { sendXlsx } from '../../common/excel';
import {
  AgingQueryDto,
  CreatePaymentDto,
  ListPaymentsQueryDto,
  OpenDocumentsQueryDto,
  PartnerQueryDto,
  StatementQueryDto,
} from './payments.dto';
import { PaymentsService } from './payments.service';

/** Payments in / out, statements and aging (T11). Contract: packages/shared/src/payments.ts */
@ApiTags('Invoicing · Payments')
@ApiBearerAuth()
@Controller('invoicing/payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  @RequirePermissions('invoicing.payment.read')
  @ApiOperation({ summary: 'List payments in and out' })
  findAll(@Query() q: ListPaymentsQueryDto) {
    return this.payments.findAll(q);
  }

  // Fixed paths are declared before ':id'.
  @Get('export')
  @RequirePermissions('invoicing.payment.read')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @ApiOperation({ summary: 'Export the filtered payments to Excel' })
  async export(@Query() q: ListPaymentsQueryDto, @Res() res: Response) {
    sendXlsx(res, `payments-${new Date().toISOString().slice(0, 10)}.xlsx`, await this.payments.exportList(q));
  }

  @Get('lookups')
  @RequirePermissions('invoicing.payment.read')
  @ApiOperation({ summary: 'Currency for the payment form' })
  lookups() {
    return this.payments.lookups();
  }

  @Get('partner-options')
  @RequirePermissions('invoicing.payment.read')
  @ApiOperation({ summary: 'Search active customers / suppliers with their open balance' })
  partnerOptions(@Query() q: PartnerQueryDto) {
    return this.payments.partnerOptions(q);
  }

  @Get('open-documents')
  @RequirePermissions('invoicing.payment.read')
  @ApiOperation({ summary: 'Open invoices / bills of a partner, oldest due first' })
  openDocuments(@Query() q: OpenDocumentsQueryDto) {
    return this.payments.openDocuments(q);
  }

  @Get('statement')
  @RequirePermissions('invoicing.payment.read')
  @ApiOperation({ summary: 'Customer or supplier statement over a period' })
  statement(@Query() q: StatementQueryDto) {
    return this.payments.statement(q);
  }

  @Get('statement/pdf')
  @RequirePermissions('invoicing.payment.read')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Statement as PDF' })
  async statementPdf(@Query() q: StatementQueryDto, @Res() res: Response) {
    const { buffer, filename } = await this.payments.statementPdf(q);
    PdfService.send(res, buffer, filename);
  }

  @Get('statement/export')
  @RequirePermissions('invoicing.payment.read')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @ApiOperation({ summary: 'Statement as Excel' })
  async statementXlsx(@Query() q: StatementQueryDto, @Res() res: Response) {
    const { buffer, filename } = await this.payments.statementXlsx(q);
    sendXlsx(res, filename, buffer);
  }

  @Get('aging')
  @RequirePermissions('invoicing.payment.read')
  @ApiOperation({ summary: 'Aged balance of customers or suppliers' })
  aging(@Query() q: AgingQueryDto) {
    return this.payments.aging(q);
  }

  @Get('aging/export')
  @RequirePermissions('invoicing.payment.read')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @ApiOperation({ summary: 'Aged balance as Excel' })
  async agingXlsx(@Query() q: AgingQueryDto, @Res() res: Response) {
    const { buffer, filename } = await this.payments.agingXlsx(q);
    sendXlsx(res, filename, buffer);
  }

  @Get(':id')
  @RequirePermissions('invoicing.payment.read')
  @ApiOperation({ summary: 'Get a payment with its allocations' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.findOne(id);
  }

  @Post()
  @RequirePermissions('invoicing.payment.record')
  @ApiOperation({ summary: 'Record a payment and allocate it to invoices' })
  create(@Body() dto: CreatePaymentDto, @CurrentUser() user: RequestUser) {
    return this.payments.create(dto, user);
  }
}
