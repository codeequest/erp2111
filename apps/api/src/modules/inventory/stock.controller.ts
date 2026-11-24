import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { isXlsx, sendXlsx, XLSX_MIME } from '../../common/excel';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import {
  StockAdjustmentDto,
  StockLevelQueryDto,
  StockMoveQueryDto,
  StockOpeningQueryDto,
  StockTransferDto,
} from './dto/stock.dto';
import { StockOperationsService } from './stock-operations.service';
import { StockQueryService } from './stock-query.service';

const IMPORT_LIMIT_BYTES = 10 * 1024 * 1024;

/** Routes and formats: see the header of packages/shared/src/stock.ts. */
@ApiTags('Inventory · Stock')
@ApiBearerAuth()
@Controller('inventory/stock')
export class StockController {
  constructor(
    private readonly query: StockQueryService,
    private readonly operations: StockOperationsService,
  ) {}

  @Get('levels')
  @RequirePermissions('inventory.stock.read')
  @ApiOperation({ summary: 'On-hand quantity and value per product and warehouse (paged)' })
  getLevels(@Query() q: StockLevelQueryDto, @CurrentUser() user: RequestUser) {
    return this.query.levels(q, user);
  }

  @Get('levels/export')
  @RequirePermissions('inventory.stock.read')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'Stock levels matching the filters as .xlsx' })
  async exportLevels(
    @Query() q: StockLevelQueryDto,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    sendXlsx(res, 'stock-levels.xlsx', await this.query.levelsXlsx(q, user));
  }

  @Get('moves')
  @RequirePermissions('inventory.stock.read')
  @ApiOperation({ summary: 'Stock ledger (filter by product, warehouse, type, dates, reference)' })
  getMoves(@Query() q: StockMoveQueryDto, @CurrentUser() user: RequestUser) {
    return this.query.moves(q, user);
  }

  @Get('moves/export')
  @RequirePermissions('inventory.stock.read')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'Stock ledger matching the filters as .xlsx' })
  async exportMoves(
    @Query() q: StockMoveQueryDto,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    sendXlsx(res, 'stock-ledger.xlsx', await this.query.movesXlsx(q, user));
  }

  @Post('adjustments')
  @RequirePermissions('inventory.stock.adjust')
  @ApiOperation({ summary: 'Post a stock adjustment after a count (reason required)' })
  adjustments(@Body() dto: StockAdjustmentDto, @CurrentUser() user: RequestUser) {
    return this.operations.adjust(dto, user);
  }

  @Post('transfers')
  @RequirePermissions('inventory.stock.transfer')
  @ApiOperation({ summary: 'Transfer stock between two warehouses' })
  transfers(@Body() dto: StockTransferDto, @CurrentUser() user: RequestUser) {
    return this.operations.transfer(dto, user);
  }

  @Get('opening-balances/template')
  @RequirePermissions('inventory.stock.adjust')
  @ApiProduces(XLSX_MIME)
  @ApiOperation({ summary: 'Download the opening stock .xlsx template' })
  async openingTemplate(@CurrentUser() user: RequestUser, @Res() res: Response) {
    sendXlsx(res, 'opening-stock-template.xlsx', await this.operations.openingTemplate(user));
  }

  @Post('opening-balances')
  @HttpCode(200)
  @RequirePermissions('inventory.stock.adjust')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: IMPORT_LIMIT_BYTES } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } },
  })
  @ApiOperation({
    summary:
      'Import opening stock and cost (go-live) from .xlsx. dryRun=true (default) previews; ' +
      'dryRun=false posts the valid rows',
  })
  openingBalances(
    @Query() q: StockOpeningQueryDto,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @CurrentUser() user: RequestUser,
  ) {
    if (!file) throw new BadRequestException('Attach an .xlsx file in the "file" field');
    if (!isXlsx(file.buffer)) throw new BadRequestException('The file must be an .xlsx workbook');
    return this.operations.importOpening(file.buffer, q.dryRun, user);
  }
}
