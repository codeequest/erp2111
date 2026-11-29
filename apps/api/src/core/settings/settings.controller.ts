import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiExcludeEndpoint,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { LOGO_MAX_BYTES } from '@erp/shared';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequestUser } from '../../common/types/request-user';
import type { UploadedFileData } from '../../common/uploads';
import { PdfService } from '../../common/pdf/pdf.service';
import { LOGO_FILE_PATTERN, SettingsService, logoDir } from './settings.service';
import { SequenceService } from './sequence.service';
import { CreateTaxRateDto, UpdateTaxRateDto } from './dto/tax-rate.dto';
import { UpdateCompanyDto, UpdateSequenceDto } from './dto/settings.dto';
import { renderSamplePdf } from './sample-pdf';

@ApiTags('Admin · Settings')
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly sequences: SequenceService,
    private readonly pdf: PdfService,
  ) {}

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
  @RequirePermissions('admin.settings.manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: LOGO_MAX_BYTES + 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } },
  })
  @ApiOperation({ summary: 'Upload or replace the company logo (PNG or JPEG, max 1 MB)' })
  setLogo(@UploadedFile() file: UploadedFileData | undefined, @CurrentUser() user: RequestUser) {
    return this.settingsService.setLogo(file, user);
  }

  @Delete('company/logo')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'Remove the company logo' })
  removeLogo(@CurrentUser() user: RequestUser) {
    return this.settingsService.removeLogo(user);
  }

  /**
   * Public so that <img> tags work without a token: names are random UUIDs and
   * the logo is printed on every document anyway.
   */
  @Public()
  @Get('logo/:file')
  @ApiExcludeEndpoint()
  serveLogo(@Param('file') file: string, @Res() res: Response) {
    const path = join(logoDir(), file);
    if (!LOGO_FILE_PATTERN.test(file) || !existsSync(path)) {
      throw new NotFoundException('Logo not found');
    }
    // A new upload always gets a new name, so the file never changes.
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path);
  }

  @Get('pdf-preview')
  @RequirePermissions('admin.settings.manage')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Sample PDF showing the company header, footer and page numbers' })
  async pdfPreview(@Res() res: Response) {
    const buffer = await renderSamplePdf(this.pdf);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="pdf-preview.pdf"');
    res.send(buffer);
  }

  // ── Tax rates ──────────────────────────────────────────────────────────────

  @Get('tax-rates')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'List tax rates (with the default flag and product counts)' })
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

  // ── Document numbering ─────────────────────────────────────────────────────

  @Get('sequences')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: "List this year's document numbering sequences" })
  getSequences() {
    return this.sequences.list();
  }

  @Patch('sequences/:id')
  @RequirePermissions('admin.settings.manage')
  @ApiOperation({ summary: 'Update a numbering sequence prefix / padding' })
  updateSequences(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSequenceDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.sequences.update(id, dto, user);
  }
}
