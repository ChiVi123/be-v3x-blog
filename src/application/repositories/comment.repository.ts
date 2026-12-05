import type { PublicImage } from '~application/repositories/image.repository';
import type { PaginationQuery } from '~application/types/pagination';
import type { CommentEntity } from '~domain/entities/comment.entity';
import type { CommentId, PostId, UserId } from '~domain/types/branded';

export interface CommentRepository {
  create(input: CommentInsertInput): Promise<CommentEntity>;
  delete(id: CommentId): Promise<void>;
  findById(id: CommentId): Promise<CommentEntity | null>;
  /** `viewerId` (nếu có) dùng để tính `likedByMe`; không có thì luôn là false. */
  findRowById(id: CommentId, viewerId?: UserId): Promise<CommentRow | null>;
  findRowsByPost(query: CommentQuery, viewerId?: UserId): Promise<CommentRow[]>;
  countByPost(postId: PostId): Promise<number>;
  /** Idempotent: đã like rồi thì không làm gì. */
  addLike(id: CommentId, userId: UserId): Promise<void>;
  /** Idempotent: chưa like thì không làm gì. */
  removeLike(id: CommentId, userId: UserId): Promise<void>;
}

export type CommentInsertInput = Pick<CommentEntity, 'content' | 'postId' | 'authorId'>;
export type CommentQuery = Pick<PaginationQuery, 'page' | 'limit' | 'sortOrder'> & { postId: PostId };
export type CommentAuthor = { id: UserId; username: string; avatar: PublicImage | null };
export type CommentRow = {
  id: CommentId;
  content: string;
  postId: PostId;
  likesCount: number;
  likedByMe: boolean;
  createdAt: Date;
  updatedAt: Date | null;
  author: CommentAuthor;
};
