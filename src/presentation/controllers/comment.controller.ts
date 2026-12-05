import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
// biome-ignore lint/style/useImportType: Facade class is required for NestJS DI reflection
import { CommentFacade } from '~application/facades/comment.facade';
import type { CommentId, UserId } from '~domain/types/branded';
import { CurrentUser } from '~presentation/decorators';
// biome-ignore lint/style/useImportType: DTO class is required for NestJS ValidationPipe metadata reflection
import { CreateCommentDto, ListCommentQueryDto } from '~presentation/dtos/comment.dto';
import { JwtAuthGuard, OptionalJwtAuthGuard } from '~presentation/guards';

const ONE_MINUTE_MS = 60_000;

@Controller('comments')
export class CommentController {
  constructor(private readonly commentFacade: CommentFacade) {}

  // Công khai; có token thì tính thêm likedByMe cho người xem.
  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  list(@Query() query: ListCommentQueryDto, @CurrentUser('id') viewerId: UserId | undefined) {
    return this.commentFacade.listComments({ ...query, viewerId });
  }

  @Post()
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: ONE_MINUTE_MS } })
  @HttpCode(HttpStatus.CREATED)
  create(@Body() body: CreateCommentDto, @CurrentUser('id') userId: UserId) {
    return this.commentFacade.createComment({ postId: body.postId, content: body.content, authorId: userId });
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', new ParseUUIDPipe()) id: CommentId, @CurrentUser('id') userId: UserId) {
    await this.commentFacade.deleteComment({ id, requesterId: userId });
  }

  @Post(':id/like')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  like(@Param('id', new ParseUUIDPipe()) id: CommentId, @CurrentUser('id') userId: UserId) {
    return this.commentFacade.likeComment({ id, userId });
  }

  @Delete(':id/like')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  unlike(@Param('id', new ParseUUIDPipe()) id: CommentId, @CurrentUser('id') userId: UserId) {
    return this.commentFacade.unlikeComment({ id, userId });
  }
}
