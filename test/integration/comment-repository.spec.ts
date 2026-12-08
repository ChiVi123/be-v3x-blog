import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { DB_CLEANUP_TOKEN, TestDatabaseModule } from 'test/utils/test-database.module';
import type { CategoryRepository } from '~application/repositories/category.repository';
import type { CommentRepository } from '~application/repositories/comment.repository';
import type { ImageRepository } from '~application/repositories/image.repository';
import type { PostRepository } from '~application/repositories/post.repository';
import type { UserRepository } from '~application/repositories/user.repository';
import { PostStatus } from '~domain/entities/post.entity';
import { Role } from '~domain/entities/user.entity';
import type { CommentId, PostId, UserId } from '~domain/types/branded';
import {
  CATEGORY_REPOSITORY_TOKEN,
  COMMENT_REPOSITORY_TOKEN,
  IMAGE_REPOSITORY_TOKEN,
  POST_REPOSITORY_TOKEN,
  USER_REPOSITORY_TOKEN,
} from '~infrastructure/config/provider-tokens';
import { DatabaseModule } from '~infrastructure/database/database.module';
import { RepositoriesModule } from '~infrastructure/repositories/repositories.module';

const ZERO_ID = '00000000-0000-0000-0000-000000000000';
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('CommentRepository Integration Tests', () => {
  let moduleRef: TestingModule;
  let commentRepository: CommentRepository;
  let userRepository: UserRepository;
  let imageRepository: ImageRepository;

  let userA: UserId;
  let userB: UserId;
  let postOne: PostId;
  let postTwo: PostId;

  const addComment = (postId: PostId, authorId: UserId, content = 'A comment') =>
    commentRepository.create({ postId, authorId, content });

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, RepositoriesModule],
    })
      .overrideModule(DatabaseModule)
      .useModule(TestDatabaseModule)
      .compile();

    commentRepository = moduleRef.get<CommentRepository>(COMMENT_REPOSITORY_TOKEN);
    userRepository = moduleRef.get<UserRepository>(USER_REPOSITORY_TOKEN);
    imageRepository = moduleRef.get<ImageRepository>(IMAGE_REPOSITORY_TOKEN);
    const postRepository = moduleRef.get<PostRepository>(POST_REPOSITORY_TOKEN);
    const categoryRepository = moduleRef.get<CategoryRepository>(CATEGORY_REPOSITORY_TOKEN);

    const base = { password: 'hashed', avatarId: null, bio: null, role: Role.USER };
    userA = (await userRepository.create({ ...base, username: 'comment-a', email: 'comment-a@example.com' })).id;
    userB = (await userRepository.create({ ...base, username: 'comment-b', email: 'comment-b@example.com' })).id;

    const category = await categoryRepository.create({ name: 'Comment Tests', slug: 'comment-tests' });
    const makePost = (title: string) =>
      postRepository.create({
        title,
        slug: title.toLowerCase().replace(/\s+/g, '-'),
        content: 'This content is definitely longer than twenty characters.',
        authorId: userA,
        categoryId: category.id,
        thumbnailId: null,
        status: PostStatus.PUBLISHED,
        publishedAt: new Date(),
      });
    postOne = (await makePost('Comment post one')).id;
    postTwo = (await makePost('Comment post two')).id;
  });

  afterAll(async () => {
    const cleanup = moduleRef.get<{ close: () => Promise<void> }>(DB_CLEANUP_TOKEN);
    await cleanup.close();
    await moduleRef.close();
  });

  describe('create and read', () => {
    it('creates a comment with no likes and a filled updatedAt', async () => {
      const comment = await addComment(postOne, userA, 'Hello there');

      expect(comment.id).toBeDefined();
      expect(comment.content).toBe('Hello there');
      expect(comment.postId).toBe(postOne);
      expect(comment.authorId).toBe(userA);
      expect(comment.likes).toEqual([]);
      expect(comment.createdAt).toBeInstanceOf(Date);
      expect(comment.updatedAt).toBeInstanceOf(Date);
    });

    it('findById returns the entity, or null for an unknown id', async () => {
      const comment = await addComment(postOne, userA);

      expect((await commentRepository.findById(comment.id))?.id).toBe(comment.id);
      expect(await commentRepository.findById(ZERO_ID as CommentId)).toBeNull();
    });

    it('findRowById returns the public shape with the author and zero likes', async () => {
      const comment = await addComment(postOne, userB, 'Row shape');

      const row = await commentRepository.findRowById(comment.id);

      expect(row).not.toBeNull();
      expect(row?.content).toBe('Row shape');
      expect(row?.likesCount).toBe(0);
      expect(row?.likedByMe).toBe(false);
      expect(row?.author).toEqual({ id: userB, username: 'comment-b', avatar: null });
      expect(row).not.toHaveProperty('likes');
      expect(row).not.toHaveProperty('authorId');
      expect(await commentRepository.findRowById(ZERO_ID as CommentId)).toBeNull();
    });

    it('includes the public avatar of the author without remoteKey', async () => {
      const image = await imageRepository.create({
        remoteKey: 'tap-blog/comment-avatar',
        url: 'https://res.cloudinary.com/demo/image/upload/comment-avatar.png',
        alt: 'Comment avatar',
        metadata: { width: 200, height: 200, format: 'png', size: 1000 },
      });
      await userRepository.update(userA, { avatarId: image.id });
      const comment = await addComment(postOne, userA);

      const row = await commentRepository.findRowById(comment.id);

      expect(Object.keys(row?.author.avatar ?? {}).sort()).toEqual(['alt', 'id', 'metadata', 'url']);
      expect(row?.author.avatar?.id).toBe(image.id);
      expect(JSON.stringify(row)).not.toContain('remoteKey');
    });
  });

  describe('likes', () => {
    it('adds a like only once per user (idempotent)', async () => {
      const comment = await addComment(postOne, userB);

      await commentRepository.addLike(comment.id, userA);
      await commentRepository.addLike(comment.id, userA);

      expect((await commentRepository.findRowById(comment.id))?.likesCount).toBe(1);
      expect((await commentRepository.findById(comment.id))?.likes).toEqual([userA]);
    });

    it('computes likedByMe for the viewer only', async () => {
      const comment = await addComment(postOne, userB);
      await commentRepository.addLike(comment.id, userA);

      expect((await commentRepository.findRowById(comment.id, userA))?.likedByMe).toBe(true);
      expect((await commentRepository.findRowById(comment.id, userB))?.likedByMe).toBe(false);
      expect((await commentRepository.findRowById(comment.id))?.likedByMe).toBe(false);
    });

    it('counts likes from different users and removes only the one requested', async () => {
      const comment = await addComment(postOne, userA);
      await commentRepository.addLike(comment.id, userA);
      await commentRepository.addLike(comment.id, userB);
      expect((await commentRepository.findRowById(comment.id))?.likesCount).toBe(2);

      await commentRepository.removeLike(comment.id, userA);

      const row = await commentRepository.findRowById(comment.id, userB);
      expect(row?.likesCount).toBe(1);
      expect(row?.likedByMe).toBe(true);
    });

    it('removeLike does nothing when the user has not liked', async () => {
      const comment = await addComment(postOne, userA);
      await commentRepository.addLike(comment.id, userA);

      await commentRepository.removeLike(comment.id, userB);

      expect((await commentRepository.findRowById(comment.id))?.likesCount).toBe(1);
    });

    it('does not change updatedAt when liking or unliking', async () => {
      const comment = await addComment(postOne, userA);
      const before = (await commentRepository.findRowById(comment.id))?.updatedAt;
      expect(before).toBeInstanceOf(Date);

      await sleep(5);
      await commentRepository.addLike(comment.id, userB);
      expect((await commentRepository.findRowById(comment.id))?.updatedAt).toEqual(before);

      await sleep(5);
      await commentRepository.removeLike(comment.id, userB);
      expect((await commentRepository.findRowById(comment.id))?.updatedAt).toEqual(before);
    });
  });

  describe('list by post', () => {
    beforeAll(async () => {
      for (const content of ['c1', 'c2', 'c3', 'c4', 'c5']) {
        await addComment(postTwo, content === 'c3' ? userB : userA, content);
        await sleep(5);
      }
    });

    it('returns only the comments of the requested post, newest first by default', async () => {
      const rows = await commentRepository.findRowsByPost({ postId: postTwo, page: 1, limit: 10 });

      expect(rows.map((row) => row.content)).toEqual(['c5', 'c4', 'c3', 'c2', 'c1']);
      expect(rows.every((row) => row.postId === postTwo)).toBe(true);
    });

    it('can list oldest first', async () => {
      const rows = await commentRepository.findRowsByPost({ postId: postTwo, page: 1, limit: 10, sortOrder: 'asc' });

      expect(rows.map((row) => row.content)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']);
    });

    it('paginates without repeating rows', async () => {
      const page1 = await commentRepository.findRowsByPost({ postId: postTwo, page: 1, limit: 2 });
      const page2 = await commentRepository.findRowsByPost({ postId: postTwo, page: 2, limit: 2 });
      const page3 = await commentRepository.findRowsByPost({ postId: postTwo, page: 3, limit: 2 });

      expect(page1.map((row) => row.content)).toEqual(['c5', 'c4']);
      expect(page2.map((row) => row.content)).toEqual(['c3', 'c2']);
      expect(page3.map((row) => row.content)).toEqual(['c1']);
    });

    it('reports likedByMe for the viewer on every row', async () => {
      const [newest] = await commentRepository.findRowsByPost({ postId: postTwo, page: 1, limit: 1 });
      await commentRepository.addLike(newest.id, userB);

      const asB = await commentRepository.findRowsByPost({ postId: postTwo, page: 1, limit: 2 }, userB);
      const asA = await commentRepository.findRowsByPost({ postId: postTwo, page: 1, limit: 2 }, userA);

      expect(asB.map((row) => row.likedByMe)).toEqual([true, false]);
      expect(asA.map((row) => row.likedByMe)).toEqual([false, false]);
      expect(asA[0].likesCount).toBe(1);
    });

    it('counts the comments of a post, and is 0 for a post without comments', async () => {
      expect(await commentRepository.countByPost(postTwo)).toBe(5);
      expect(await commentRepository.countByPost(ZERO_ID as PostId)).toBe(0);
    });
  });

  describe('delete', () => {
    it('removes the comment', async () => {
      const comment = await addComment(postOne, userA);

      await commentRepository.delete(comment.id);

      expect(await commentRepository.findById(comment.id)).toBeNull();
      expect(await commentRepository.findRowById(comment.id)).toBeNull();
    });
  });
});
