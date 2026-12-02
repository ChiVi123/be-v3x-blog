import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, count, eq, like } from 'drizzle-orm';
import type {
  PostDetail,
  PostInput,
  PostManaged,
  PostQuery,
  PostRepository,
  PostRow,
  PostStatusInput,
  PostUpdateInput,
} from '~application/repositories/post.repository';
import type { PostEntity } from '~domain/entities/post.entity';
import { ConflictException } from '~domain/exceptions';
import type { PostId, UserId } from '~domain/types/branded';
import { DRIZZLE_DB_TOKEN } from '~infrastructure/config/provider-tokens';
import { posts } from '~infrastructure/database/drizzle/schema';
import { buildPostSearchText, normalizeSearchText } from '~infrastructure/database/drizzle/search-text';
import type { DrizzleDB } from '~infrastructure/database/drizzle/types';

const WORDS_PER_MINUTE = 200;
// search_text chứa cả nội dung bài, tuyệt đối không để lọt ra API.
const QUERY_ROW = {
  authorId: false,
  categoryId: false,
  thumbnailId: false,
  content: false,
  searchText: false,
} as const;
const QUERY_DETAIL = { authorId: false, categoryId: false, thumbnailId: false, searchText: false } as const;
const QUERY_ENTITY = { searchText: false } as const;
const QUERY_WITH = {
  author: {
    columns: { id: true, username: true, bio: true, avatarId: true, createdAt: true },
    with: { avatar: { columns: { id: true, url: true, alt: true, metadata: true } } },
  },
  category: true,
  thumbnail: { columns: { id: true, url: true, alt: true, metadata: true } },
} as const;
// Dùng cho .returning(): mọi cột của PostEntity, không có searchText.
const POST_COLUMNS = {
  id: posts.id,
  title: posts.title,
  slug: posts.slug,
  content: posts.content,
  readingTime: posts.readingTime,
  status: posts.status,
  publishedAt: posts.publishedAt,
  categoryId: posts.categoryId,
  authorId: posts.authorId,
  thumbnailId: posts.thumbnailId,
  createdAt: posts.createdAt,
  updatedAt: posts.updatedAt,
};

const LIKE_SPECIAL_CHARS = /[\\%_]/g;

function calcReadingTime(content: string): number {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
}

const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && typeof current === 'object' && current !== null; depth += 1) {
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

// Trùng slug thì báo ConflictException (409); lỗi khác giữ nguyên.
function rethrowWriteError(error: unknown): never {
  if (isUniqueViolation(error)) {
    throw new ConflictException('A post with this title already exists');
  }
  throw error;
}

// Từ khóa được chuẩn hóa giống search_text; ký tự đặc biệt của LIKE được escape để coi là chữ thường.
function buildSearchPattern(query?: string): string | undefined {
  const keyword = query ? normalizeSearchText(query) : '';
  return keyword ? `%${keyword.replace(LIKE_SPECIAL_CHARS, '\\$&')}%` : undefined;
}

// Chỉ thêm điều kiện khi có giá trị, các điều kiện kết hợp bằng AND
function buildPostFilter({
  author,
  category,
  status,
  query,
}: Pick<PostQuery, 'author' | 'category' | 'status' | 'query'>) {
  const pattern = buildSearchPattern(query);
  return {
    ...(author ? { authorId: { eq: author } } : {}),
    ...(category ? { categoryId: { eq: category } } : {}),
    ...(status ? { status: { eq: status } } : {}),
    ...(pattern ? { searchText: { like: pattern } } : {}),
  };
}

@Injectable()
export class DrizzlePostRepository implements PostRepository {
  // biome-ignore lint/correctness/noUnusedPrivateClassMembers: logger will be used in the future
  private readonly logger = new Logger(DrizzlePostRepository.name);

  constructor(@Inject(DRIZZLE_DB_TOKEN) private readonly db: DrizzleDB) {}

  async create(post: PostInput): Promise<PostEntity> {
    try {
      const [result] = await this.db
        .insert(posts)
        .values({
          ...post,
          readingTime: calcReadingTime(post.content),
          searchText: buildPostSearchText(post.title, post.content),
        })
        .returning(POST_COLUMNS);
      return result;
    } catch (error) {
      rethrowWriteError(error);
    }
  }

  async update(id: PostId, post: PostUpdateInput): Promise<PostEntity> {
    try {
      const searchPatch = await this.buildSearchTextPatch(id, post);
      const [result] = await this.db
        .update(posts)
        .set({
          ...post,
          ...(post.content !== undefined ? { readingTime: calcReadingTime(post.content) } : {}),
          ...searchPatch,
          updatedAt: new Date(),
        })
        .where(eq(posts.id, id))
        .returning(POST_COLUMNS);
      return result;
    } catch (error) {
      rethrowWriteError(error);
    }
  }

  async updateStatus(id: PostId, input: PostStatusInput): Promise<PostEntity> {
    const [result] = await this.db
      .update(posts)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(posts.id, id))
      .returning(POST_COLUMNS);
    return result;
  }

  async delete(id: PostId): Promise<void> {
    await this.db.delete(posts).where(eq(posts.id, id));
  }

  async findById(id: PostId): Promise<PostEntity | null> {
    const post = await this.db.query.posts.findFirst({ where: { id: { eq: id } }, columns: QUERY_ENTITY });
    return post ?? null;
  }

  async findDetailById(id: PostId): Promise<PostManaged | null> {
    const post = await this.db.query.posts.findFirst({
      where: { id: { eq: id } },
      columns: QUERY_ENTITY,
      with: { author: QUERY_WITH.author, thumbnail: QUERY_WITH.thumbnail },
    });
    return post ?? null;
  }

  async findBy<Key extends keyof PostEntity, Value extends PostEntity[Key]>(
    key: Key,
    value: Value,
  ): Promise<PostDetail | null> {
    const post = await this.db.query.posts.findFirst({
      where: { [key]: { eq: value } },
      columns: QUERY_DETAIL,
      with: QUERY_WITH,
    });
    return post ?? null;
  }

  async findAll(query: PostQuery): Promise<PostRow[]> {
    const { page = 1, limit = 10, sortBy = 'createdAt', sortOrder = 'desc' } = query;
    const offset = Math.max(0, (page - 1) * limit);

    const postsResult = await this.db.query.posts.findMany({
      where: buildPostFilter(query),
      limit,
      offset,
      orderBy: (posts, { desc, asc }) => (sortOrder === 'desc' ? [desc(posts[sortBy])] : [asc(posts[sortBy])]),
      columns: QUERY_ROW,
      with: QUERY_WITH,
    });

    return postsResult;
  }

  async findByUserId(userId: UserId): Promise<PostRow[]> {
    const posts = await this.db.query.posts.findMany({
      where: { authorId: { eq: userId } },
      columns: QUERY_ROW,
      with: QUERY_WITH,
    });
    return posts ?? [];
  }

  async count(query: PostQuery): Promise<number> {
    const { author, category, status } = query;
    const pattern = buildSearchPattern(query.query);
    const result = await this.db
      .select({ count: count(posts.id) })
      .from(posts)
      .where(
        and(
          author ? eq(posts.authorId, author) : undefined,
          category ? eq(posts.categoryId, category) : undefined,
          status ? eq(posts.status, status) : undefined,
          pattern ? like(posts.searchText, pattern) : undefined,
        ),
      );

    return result[0].count;
  }

  // Sửa tiêu đề hoặc nội dung thì tính lại search_text; cần giá trị hiện tại của phần không được sửa.
  private async buildSearchTextPatch(id: PostId, patch: Pick<PostUpdateInput, 'title' | 'content'>) {
    if (patch.title === undefined && patch.content === undefined) {
      return {};
    }
    const [current] = await this.db
      .select({ title: posts.title, content: posts.content })
      .from(posts)
      .where(eq(posts.id, id))
      .limit(1);
    if (!current) {
      return {};
    }
    return { searchText: buildPostSearchText(patch.title ?? current.title, patch.content ?? current.content) };
  }
}
