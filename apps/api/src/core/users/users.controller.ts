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
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestUser } from '../../common/types/request-user';
import { UsersService } from './users.service';
import { CreateUserDto, ListUsersQueryDto, ResetPasswordDto, UpdateUserDto } from './dto/user.dto';

@ApiTags('Admin · Users')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions('admin.users.manage')
  @ApiOperation({ summary: 'List users (search by name or email, filter by status)' })
  findAll(@Query() query: ListUsersQueryDto) {
    return this.usersService.list(query);
  }

  @Get('role-options')
  @RequirePermissions('admin.users.manage')
  @ApiOperation({ summary: 'Roles that can be assigned to a user' })
  roleOptions() {
    return this.usersService.roleOptions();
  }

  @Get(':id')
  @RequirePermissions('admin.users.manage')
  @ApiOperation({ summary: 'Get a user with their roles' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersService.get(id);
  }

  @Post()
  @RequirePermissions('admin.users.manage')
  @ApiOperation({ summary: 'Create a user and assign roles' })
  create(@Body() dto: CreateUserDto, @CurrentUser() user: RequestUser) {
    return this.usersService.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('admin.users.manage')
  @ApiOperation({ summary: 'Update a user (name, email, roles)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.usersService.update(id, dto, user);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @RequirePermissions('admin.users.manage')
  @ApiOperation({ summary: 'Deactivate a user and revoke their sessions (users are never deleted)' })
  deactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.usersService.deactivate(id, user);
  }

  @Post(':id/activate')
  @HttpCode(200)
  @RequirePermissions('admin.users.manage')
  @ApiOperation({ summary: 'Re-activate a user' })
  activate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.usersService.activate(id, user);
  }

  @Post(':id/reset-password')
  @HttpCode(204)
  @RequirePermissions('admin.users.manage')
  @ApiOperation({ summary: 'Set a new password for a user (revokes their sessions)' })
  resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResetPasswordDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.usersService.resetPassword(id, dto, user);
  }
}
