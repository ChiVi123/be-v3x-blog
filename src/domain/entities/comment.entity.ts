import type { CommentId, PostId, UserId } from '~domain/types/branded';
import type { BaseEntity } from './base.entity';

export interface CommentEntity extends BaseEntity<CommentId> {
  content: string;
  likes: UserId[];
  postId: PostId;
  authorId: UserId;
}
