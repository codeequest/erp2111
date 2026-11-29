import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { AuditService } from './audit.service';
import { AuditLogQueryDto } from './dto/audit-log.dto';

@ApiTags('Admin · Audit log')
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions('admin.audit.read')
  @ApiOperation({ summary: 'Search the audit log (filter by user, entity, date)' })
  findAll(@Query() query: AuditLogQueryDto) {
    return this.auditService.search(query);
  }

  @Get('filters')
  @RequirePermissions('admin.audit.read')
  @ApiOperation({ summary: 'Users, entities and actions that appear in the log (for filters)' })
  filters() {
    return this.auditService.filters();
  }
}
