import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestUser } from '../../common/types/request-user';
import { MAX_IMAGE_BYTES, UploadedFileData } from '../../modules/inventory/product-bulk.service';
import { companyLogoDir, LOGO_FILE_PATTERN } from '../services/company-files';
import { PdfService } from '../services/pdf.service';
import { SettingsService } from './settings.service';
import { CreateTaxRateDto, UpdateTaxRateDto } from './dto/tax-rate.dto';
import { UpdateCompanyDto } from './dto/company.dto';
import { SequenceListQueryDto, UpdateSequenceDto } from './dto/sequence.dto';

const FILE_BODY = {
  schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } },
};

/** Routes and formats: packages/shared/src/settings.ts */
@ApiTags('Admin · Settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  // ── Company ────────────────────────────────────────────────────────────────

  @Get('company')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'Get company settings' })
  getCompany() {
    return this.settingsService.getCompany();
  }

  @Patch('company')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'Update company settings' })
  updateCompany(@Body() dto: UpdateCompanyDto, @CurrentUser() user: RequestUser) {
    return this.settingsService.updateCompany(dto, user);
  }

  @Post('company/logo')
  @HttpCode(200)
  @RequirePermissions('admin.settings.manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES + 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody(FILE_BODY)
  @ApiOperation({ summary: 'Upload or replace the company logo (PNG or JPEG, max 2 MB)' })
  setLogo(@UploadedFile() file: UploadedFileData | undefined, @CurrentUser() user: RequestUser) {
    return this.settingsService.setLogo(file, user);
  }

  @Delete('company/logo')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'Remove the company logo' })
  removeLogo(@CurrentUser() user: RequestUser) {
    return this.settingsService.removeLogo(user);
  }

  /** Public so that <img> works without a token: random names, a logo is not sensitive. */
  @Public()
  @Get('company/logo/:file')
  @ApiOperation({ summary: 'Serve the company logo (public)' })
  serveLogo(@Param('file') file: string, @Res() res: Response) {
    const path = join(companyLogoDir(), file);
    if (!LOGO_FILE_PATTERN.test(file) || !existsSync(path)) {
      throw new NotFoundException('Logo not found');
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path);
  }

  // ── Tax rates ──────────────────────────────────────────────────────────────

  @Get('tax-rates')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'List tax rates' })
  getTaxRates() {
    return this.settingsService.listTaxRates();
  }

  @Post('tax-rates')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'Create a tax rate' })
  createTaxRate(@Body() dto: CreateTaxRateDto, @CurrentUser() user: RequestUser) {
    return this.settingsService.createTaxRate(dto, user);
  }

  @Patch('tax-rates/:id')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'Update a tax rate' })
  updateTaxRate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaxRateDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.settingsService.updateTaxRate(id, dto, user);
  }

  @Post('tax-rates/:id/default')
  @HttpCode(200)
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'Make this tax rate the company default' })
  setDefaultTaxRate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.settingsService.setDefaultTaxRate(id, user);
  }

  // ── Numbering ──────────────────────────────────────────────────────────────

  @Get('sequences')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'List document numbering sequences of a year (default: current)' })
  getSequences(@Query() query: SequenceListQueryDto) {
    return this.settingsService.listSequences(query.year);
  }

  @Patch('sequences/:id')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'Update a numbering sequence (prefix, padding, includeYear)' })
  updateSequence(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSequenceDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.settingsService.updateSequence(id, dto, user);
  }

  // ── PDF ────────────────────────────────────────────────────────────────────

  @Get('pdf-preview')
  @RequirePermissions('admin.settings.manage')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Sample PDF with the company header (layout preview)' })
  async pdfPreview(@Res() res: Response) {
    PdfService.send(res, await this.settingsService.pdfPreview(), 'preview.pdf');
  }
}
