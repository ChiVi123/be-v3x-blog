import type { CommentRepository, CommentRow } from '~application/repositories/comment.repository';
import type { PostRepository } from '~application/repositories/post.repository';
import type { UserRepository } from '~application/repositories/user.repository';
import { PostStatus, Role, UserStatus } from '~domain/entities';
import { EntityNotFoundException, ForbiddenException, UnauthorizedException } from '~domain/exceptions';
import type { CommentId, PostId, UserId } from '~domain/types/branded';

export type ListCommentsParams = {
  postId: PostId;
  page?: number;
  limit?: number;
  sortOrder?: 'asc' | 'desc';
  // Người xem (nếu đã đăng nhập), dùng để tính likedByMe.
  viewerId?: UserId;
};

export type CreateCommentParams = {
  postId: PostId;
  authorId: UserId;
  content: string;
};

export type DeleteCommentParams = {
  id: CommentId;
  requesterId: UserId;
};

export type CommentLikeParams = {
  id: CommentId;
  userId: UserId;
};

export type CommentLikeResult = {
  likesCount: number;
  likedByMe: boolean;
};

export class CommentFacade {
  constructor(
    private readonly commentRepository: CommentRepository,
    private readonly postRepository: PostRepository,
    private readonly userRepository: UserRepository,
  ) {}

  // --- Queries công khai ---

  async listComments({ postId, page = 1, limit = 10, sortOrder = 'desc', viewerId }: ListCommentsParams) {
    await this.requirePublishedPost(postId);

    const [data, total] = await Promise.all([
      this.commentRepository.findRowsByPost({ postId, page, limit, sortOrder }, viewerId),
      this.commentRepository.countByPost(postId),
    ]);
    return { data, total };
  }

  // --- Commands ---

  async createComment({ postId, authorId, content }: CreateCommentParams): Promise<CommentRow> {
    await this.requireActiveRequester(authorId);
    await this.requirePublishedPost(postId);

    const created = await this.commentRepository.create({ postId, authorId, content });
    return this.requireRow(created.id, authorId);
  }

  async deleteComment({ id, requesterId }: DeleteCommentParams): Promise<void> {
    const requesterRole = await this.requireActiveRequester(requesterId);

    const comment = await this.commentRepository.findById(id);
    if (!comment) {
      throw new EntityNotFoundException('Comment', id);
    }

    // Kiểm tra điều kiện rẻ trước; chỉ tra bài viết khi cần xét quyền tác giả bài.
    const canDelete =
      comment.authorId === requesterId ||
      requesterRole === Role.ADMIN ||
      (await this.isPostAuthor(comment.postId, requesterId));
    if (!canDelete) {
      throw new ForbiddenException('You are not allowed to delete this comment');
    }

    await this.commentRepository.delete(id);
  }

  async likeComment({ id, userId }: CommentLikeParams): Promise<CommentLikeResult> {
    await this.requireLikeableComment(id, userId);
    await this.commentRepository.addLike(id, userId);
    return this.readLikeResult(id, userId);
  }

  async unlikeComment({ id, userId }: CommentLikeParams): Promise<CommentLikeResult> {
    await this.requireLikeableComment(id, userId);
    await this.commentRepository.removeLike(id, userId);
    return this.readLikeResult(id, userId);
  }

  // --- Helpers ---

  // Đọc role từ DB (không tin JWT): user bị khóa hoặc bị hạ quyền mất hiệu lực ngay.
  private async requireActiveRequester(userId: UserId): Promise<Role> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    if (user.status === UserStatus.BANNED) {
      throw new ForbiddenException('Account is banned');
    }
    return user.role;
  }

  // Bài nháp hoặc không tồn tại đều trả 404 để không lộ bài chưa xuất bản.
  private async requirePublishedPost(postId: PostId): Promise<void> {
    const post = await this.postRepository.findById(postId);
    if (!post || post.status !== PostStatus.PUBLISHED) {
      throw new EntityNotFoundException('Post', postId);
    }
  }

  private async isPostAuthor(postId: PostId, userId: UserId): Promise<boolean> {
    const post = await this.postRepository.findById(postId);
    return post?.authorId === userId;
  }

  private async requireLikeableComment(id: CommentId, userId: UserId): Promise<void> {
    await this.requireActiveRequester(userId);

    const comment = await this.commentRepository.findById(id);
    if (!comment) {
      throw new EntityNotFoundException('Comment', id);
    }
    await this.requirePublishedPost(comment.postId);
  }

  private async requireRow(id: CommentId, viewerId: UserId): Promise<CommentRow> {
    const row = await this.commentRepository.findRowById(id, viewerId);
    if (!row) {
      throw new EntityNotFoundException('Comment', id);
    }
    return row;
  }

  private async readLikeResult(id: CommentId, userId: UserId): Promise<CommentLikeResult> {
    const { likesCount, likedByMe } = await this.requireRow(id, userId);
    return { likesCount, likedByMe };
  }
}
