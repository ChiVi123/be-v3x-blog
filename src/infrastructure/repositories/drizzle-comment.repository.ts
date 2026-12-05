import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import type {
  CommentInsertInput,
  CommentQuery,
  CommentRepository,
  CommentRow,
} from '~application/repositories/comment.repository';
import type { PublicImage } from '~application/repositories/image.repository';
import type { CommentEntity } from '~domain/entities/comment.entity';
import type { CommentId, PostId, UserId } from '~domain/types/branded';
import { DRIZZLE_DB_TOKEN } from '~infrastructure/config/provider-tokens';
import { comments, images, users } from '~infrastructure/database/drizzle/schema';
import type { DrizzleDB } from '~infrastructure/database/drizzle/types';

type CommentSelectRow = {
  id: CommentId;
  content: string;
  postId: PostId;
  likesCount: number;
  likedByMe: boolean;
  createdAt: Date;
  updatedAt: Date | null;
  author: { id: UserId; username: string };
  avatar: PublicImage | null;
};

// Chỉ chọn các cột an toàn để công khai (không email, password, remoteKey).
function rowSelection(viewerId?: UserId) {
  return {
    id: comments.id,
    content: comments.content,
    postId: comments.postId,
    likesCount: sql<number>`cardinality(${comments.likes})`,
    likedByMe: viewerId ? sql<boolean>`${viewerId}::uuid = ANY(${comments.likes})` : sql<boolean>`false`,
    createdAt: comments.createdAt,
    updatedAt: comments.updatedAt,
    author: { id: users.id, username: users.username },
    // leftJoin: user chưa có avatar thì cả object này là null.
    avatar: { id: images.id, url: images.url, alt: images.alt, metadata: images.metadata },
  };
}

function toCommentRow({ author, avatar, ...rest }: CommentSelectRow): CommentRow {
  return { ...rest, author: { ...author, avatar } };
}

@Injectable()
export class DrizzleCommentRepository implements CommentRepository {
  constructor(@Inject(DRIZZLE_DB_TOKEN) private readonly db: DrizzleDB) {}

  async create(input: CommentInsertInput): Promise<CommentEntity> {
    const [result] = await this.db.insert(comments).values(input).returning();
    return result;
  }

  async delete(id: CommentId): Promise<void> {
    await this.db.delete(comments).where(eq(comments.id, id));
  }

  async findById(id: CommentId): Promise<CommentEntity | null> {
    const comment = await this.db.query.comments.findFirst({ where: { id: { eq: id } } });
    return comment ?? null;
  }

  async findRowById(id: CommentId, viewerId?: UserId): Promise<CommentRow | null> {
    const [row] = await this.db
      .select(rowSelection(viewerId))
      .from(comments)
      .innerJoin(users, eq(users.id, comments.authorId))
      .leftJoin(images, eq(images.id, users.avatarId))
      .where(eq(comments.id, id))
      .limit(1);
    return row ? toCommentRow(row) : null;
  }

  async findRowsByPost(
    { postId, page = 1, limit = 10, sortOrder = 'desc' }: CommentQuery,
    viewerId?: UserId,
  ): Promise<CommentRow[]> {
    const offset = Math.max(0, (page - 1) * limit);

    const rows = await this.db
      .select(rowSelection(viewerId))
      .from(comments)
      .innerJoin(users, eq(users.id, comments.authorId))
      .leftJoin(images, eq(images.id, users.avatarId))
      .where(eq(comments.postId, postId))
      .orderBy(sortOrder === 'desc' ? desc(comments.createdAt) : asc(comments.createdAt), asc(comments.id))
      .limit(limit)
      .offset(offset);

    return rows.map(toCommentRow);
  }

  async countByPost(postId: PostId): Promise<number> {
    const [result] = await this.db
      .select({ count: count(comments.id) })
      .from(comments)
      .where(eq(comments.postId, postId));
    return result.count;
  }

  async addLike(id: CommentId, userId: UserId): Promise<void> {
    await this.db
      .update(comments)
      .set({
        likes: sql`array_append(${comments.likes}, ${userId}::uuid)`,
        // Like không phải sửa bình luận: giữ nguyên updatedAt (nếu không, $onUpdate sẽ tự đổi).
        updatedAt: sql`${comments.updatedAt}`,
      })
      .where(and(eq(comments.id, id), sql`NOT (${userId}::uuid = ANY(${comments.likes}))`));
  }

  async removeLike(id: CommentId, userId: UserId): Promise<void> {
    await this.db
      .update(comments)
      .set({
        likes: sql`array_remove(${comments.likes}, ${userId}::uuid)`,
        updatedAt: sql`${comments.updatedAt}`,
      })
      .where(eq(comments.id, id));
  }
}
