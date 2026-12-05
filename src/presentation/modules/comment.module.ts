import { Module } from '@nestjs/common';
import { CommentFacade } from '~application/facades/comment.facade';
import type { CommentRepository } from '~application/repositories/comment.repository';
import type { PostRepository } from '~application/repositories/post.repository';
import type { UserRepository } from '~application/repositories/user.repository';
import {
  COMMENT_REPOSITORY_TOKEN,
  POST_REPOSITORY_TOKEN,
  USER_REPOSITORY_TOKEN,
} from '~infrastructure/config/provider-tokens';
import { CommentController } from '~presentation/controllers/comment.controller';

@Module({
  controllers: [CommentController],
  providers: [
    {
      provide: CommentFacade,
      useFactory: (commentRepo: CommentRepository, postRepo: PostRepository, userRepo: UserRepository) =>
        new CommentFacade(commentRepo, postRepo, userRepo),
      inject: [COMMENT_REPOSITORY_TOKEN, POST_REPOSITORY_TOKEN, USER_REPOSITORY_TOKEN],
    },
  ],
})
export class CommentModule {}
