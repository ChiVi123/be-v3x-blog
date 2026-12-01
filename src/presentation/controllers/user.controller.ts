import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
// biome-ignore lint/style/useImportType: Facade class is required for NestJS DI reflection
import { UserFacade } from '~application/facades/user.facade';
import type { UserId } from '~domain/types/branded';
import { CurrentUser } from '~presentation/decorators';
// biome-ignore lint/style/useImportType: DTO class is required for NestJS ValidationPipe metadata reflection
import { SearchUserQueryDto, UpdateProfileDto } from '~presentation/dtos/user.dto';
import { JwtAuthGuard } from '~presentation/guards';

@Controller('users')
export class UserController {
  constructor(private readonly userFacade: UserFacade) {}

  @Get('search')
  search(@Query() query: SearchUserQueryDto) {
    return this.userFacade.search(query);
  }

  @Patch('me')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  updateMe(@Body() body: UpdateProfileDto, @CurrentUser('id') userId: UserId) {
    return this.userFacade.updateProfile({ id: userId, ...body });
  }

  @Get(':id')
  getAuthor(@Param('id', new ParseUUIDPipe()) id: UserId) {
    return this.userFacade.getAuthor(id);
  }
}
