import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { CategoryRepository } from '~application/repositories/category.repository';
import type { PostRepository } from '~application/repositories/post.repository';
import type { UserRepository } from '~application/repositories/user.repository';
import { PostStatus } from '~domain/entities/post.entity';
import { Role, UserStatus } from '~domain/entities/user.entity';
import type { UserId } from '~domain/types/branded';
import { AppConfigService } from '~infrastructure/config/env';
import {
  CATEGORY_REPOSITORY_TOKEN,
  POST_REPOSITORY_TOKEN,
  USER_REPOSITORY_TOKEN,
} from '~infrastructure/config/provider-tokens';
import { DatabaseModule } from '~infrastructure/database/database.module';
import { AppModule } from '../../src/app.module';
import { configureApplication } from '../../src/app.setup';
import { DB_CLEANUP_TOKEN, TestDatabaseModule } from '../utils/test-database.module';

const PASSWORD = 'password123';
const POST_AUTHOR_EMAIL = 'cmt_post_author@example.com';
const WRITER_EMAIL = 'cmt_writer@example.com';
const OTHER_EMAIL = 'cmt_other@example.com';
const ADMIN_EMAIL = 'cmt_admin@example.com';
const UNKNOWN_ID = '123e4567-e89b-42d3-a456-426614174000';
const PUBLIC_COMMENT_KEYS = ['author', 'content', 'createdAt', 'id', 'likedByMe', 'likesCount', 'postId', 'updatedAt'];

describe('Comments (e2e)', () => {
  let app: INestApplication;
  let moduleFixture: TestingModule;
  let serverUrl: string;
  let otherId: UserId;
  let publishedPostId: string;
  let draftPostId: string;
  let postAuthorToken: string;
  let writerToken: string;
  let otherToken: string;
  let adminToken: string;
  let firstCommentId: string;

  async function call(method: string, path: string, options: { token?: string; body?: unknown } = {}) {
    return fetch(`${serverUrl}${path}`, {
      method,
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  }

  async function login(email: string): Promise<string> {
    const response = await fetch(`${serverUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Bun-E2E-Agent/1.0' },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    return (await response.json()).accessToken;
  }

  async function postComment(token: string, content: string, postId = publishedPostId) {
    return call('POST', '/comments', { token, body: { postId, content } });
  }

  beforeAll(async () => {
    process.env.JWT_SECRET ||= 'test-jwt-secret';
    process.env.DB_URL ||= 'postgresql://user:password@localhost:5432/blog';

    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideModule(DatabaseModule)
      .useModule(TestDatabaseModule)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApplication(app, moduleFixture.get(AppConfigService));
    await app.init();
    await app.listen(0);
    serverUrl = await app.getUrl();

    const userRepository = moduleFixture.get<UserRepository>(USER_REPOSITORY_TOKEN);
    const categoryRepository = moduleFixture.get<CategoryRepository>(CATEGORY_REPOSITORY_TOKEN);
    const postRepository = moduleFixture.get<PostRepository>(POST_REPOSITORY_TOKEN);
    const bcrypt = await import('bcrypt');
    const password = await bcrypt.hash(PASSWORD, 10);
    const base = { password, avatarId: null, bio: null };

    const postAuthor = await userRepository.create({
      ...base,
      username: 'cmt_post_author',
      email: POST_AUTHOR_EMAIL,
      role: Role.USER,
    });
    await userRepository.create({ ...base, username: 'cmt_writer', email: WRITER_EMAIL, role: Role.USER });
    otherId = (await userRepository.create({ ...base, username: 'cmt_other', email: OTHER_EMAIL, role: Role.USER })).id;
    await userRepository.create({ ...base, username: 'cmt_admin', email: ADMIN_EMAIL, role: Role.ADMIN });

    const category = await categoryRepository.create({ name: 'Comment E2E', slug: 'comment-e2e' });
    const content = 'This content is definitely longer than twenty characters.';
    const makePost = (title: string, status: PostStatus) =>
      postRepository.create({
        title,
        slug: title.toLowerCase().replace(/\s+/g, '-'),
        content,
        authorId: postAuthor.id,
        categoryId: category.id,
        thumbnailId: null,
        status,
        publishedAt: status === PostStatus.PUBLISHED ? new Date() : null,
      });
    publishedPostId = (await makePost('Comment e2e published', PostStatus.PUBLISHED)).id;
    draftPostId = (await makePost('Comment e2e draft', PostStatus.DRAFT)).id;

    postAuthorToken = await login(POST_AUTHOR_EMAIL);
    writerToken = await login(WRITER_EMAIL);
    otherToken = await login(OTHER_EMAIL);
    adminToken = await login(ADMIN_EMAIL);
  }, 30000);

  afterAll(async () => {
    const cleanup = moduleFixture?.get<{ close: () => Promise<void> }>(DB_CLEANUP_TOKEN);
    await cleanup?.close();
    await app?.close();
  }, 30000);

  describe('POST /comments', () => {
    it('returns 401 without an access token', async () => {
      const response = await call('POST', '/comments', { body: { postId: publishedPostId, content: 'Hi' } });

      expect(response.status).toBe(401);
    });

    it('returns 400 for an empty or whitespace-only content', async () => {
      expect((await postComment(writerToken, '   ')).status).toBe(400);
    });

    it('returns 400 for content longer than 2000 characters', async () => {
      expect((await postComment(writerToken, 'a'.repeat(2001))).status).toBe(400);
    });

    it('returns 400 when the body contains non-whitelisted fields', async () => {
      const response = await call('POST', '/comments', {
        token: writerToken,
        body: { postId: publishedPostId, content: 'Hi', likes: [] },
      });

      expect(response.status).toBe(400);
    });

    it('returns 404 for a draft post', async () => {
      expect((await postComment(writerToken, 'Hi', draftPostId)).status).toBe(404);
    });

    it('creates a comment and returns only the public fields', async () => {
      const response = await postComment(writerToken, '  Bài hay quá  ');

      expect(response.status).toBe(201);
      const text = await response.text();
      expect(text).not.toContain('"email"');
      expect(text).not.toContain('"password"');
      expect(text).not.toContain('remoteKey');
      const body = JSON.parse(text);
      expect(Object.keys(body).sort()).toEqual(PUBLIC_COMMENT_KEYS);
      expect(body.content).toBe('Bài hay quá');
      expect(body.likesCount).toBe(0);
      expect(body.author.username).toBe('cmt_writer');
      firstCommentId = body.id;
    });
  });

  describe('GET /comments', () => {
    it('is public and returns the list with the total', async () => {
      const response = await call('GET', `/comments?postId=${publishedPostId}`);

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.total).toBe(1);
      expect(body.data[0].id).toBe(firstCommentId);
      expect(body.data[0].likedByMe).toBe(false);
    });

    it('returns 400 when postId is missing or not a UUID', async () => {
      expect((await call('GET', '/comments')).status).toBe(400);
      expect((await call('GET', '/comments?postId=not-a-uuid')).status).toBe(400);
    });

    it('returns 404 for a draft post and for an unknown post', async () => {
      expect((await call('GET', `/comments?postId=${draftPostId}`)).status).toBe(404);
      expect((await call('GET', `/comments?postId=${UNKNOWN_ID}`)).status).toBe(404);
    });

    it('returns 401 when a token is sent but invalid, so the client can refresh', async () => {
      const response = await call('GET', `/comments?postId=${publishedPostId}`, { token: 'invalid.token' });

      expect(response.status).toBe(401);
    });
  });

  describe('likes', () => {
    it('returns 401 without an access token', async () => {
      expect((await call('POST', `/comments/${firstCommentId}/like`)).status).toBe(401);
      expect((await call('DELETE', `/comments/${firstCommentId}/like`)).status).toBe(401);
    });

    it('returns 400 for an id that is not a UUID and 404 for an unknown comment', async () => {
      expect((await call('POST', '/comments/not-a-uuid/like', { token: otherToken })).status).toBe(400);
      expect((await call('POST', `/comments/${UNKNOWN_ID}/like`, { token: otherToken })).status).toBe(404);
    });

    it('likes only once even when repeated, and the viewer sees likedByMe', async () => {
      const first = await call('POST', `/comments/${firstCommentId}/like`, { token: otherToken });
      const second = await call('POST', `/comments/${firstCommentId}/like`, { token: otherToken });

      expect(first.status).toBe(200);
      expect(await first.json()).toEqual({ likesCount: 1, likedByMe: true });
      expect(await second.json()).toEqual({ likesCount: 1, likedByMe: true });

      const asOther = await (await call('GET', `/comments?postId=${publishedPostId}`, { token: otherToken })).json();
      const asAnonymous = await (await call('GET', `/comments?postId=${publishedPostId}`)).json();
      expect(asOther.data[0].likedByMe).toBe(true);
      expect(asAnonymous.data[0].likedByMe).toBe(false);
      expect(asAnonymous.data[0].likesCount).toBe(1);
    });

    it('unlikes and stays at zero when repeated', async () => {
      const first = await call('DELETE', `/comments/${firstCommentId}/like`, { token: otherToken });
      const second = await call('DELETE', `/comments/${firstCommentId}/like`, { token: otherToken });

      expect(first.status).toBe(200);
      expect(await first.json()).toEqual({ likesCount: 0, likedByMe: false });
      expect(await second.json()).toEqual({ likesCount: 0, likedByMe: false });
    });
  });

  describe('DELETE /comments/:id', () => {
    it('returns 401 without an access token', async () => {
      expect((await call('DELETE', `/comments/${firstCommentId}`)).status).toBe(401);
    });

    it('returns 403 for an unrelated regular user', async () => {
      const response = await call('DELETE', `/comments/${firstCommentId}`, { token: otherToken });

      expect(response.status).toBe(403);
    });

    it('lets the writer delete their own comment', async () => {
      const response = await call('DELETE', `/comments/${firstCommentId}`, { token: writerToken });

      expect(response.status).toBe(204);
      expect((await call('DELETE', `/comments/${firstCommentId}`, { token: writerToken })).status).toBe(404);
    });

    it('lets the author of the post delete a comment written by someone else', async () => {
      const created = await (await postComment(writerToken, 'Để tác giả bài xóa')).json();

      const response = await call('DELETE', `/comments/${created.id}`, { token: postAuthorToken });

      expect(response.status).toBe(204);
    });

    it('lets an admin delete any comment', async () => {
      const created = await (await postComment(writerToken, 'Để admin xóa')).json();

      const response = await call('DELETE', `/comments/${created.id}`, { token: adminToken });

      expect(response.status).toBe(204);
      const list = await (await call('GET', `/comments?postId=${publishedPostId}`)).json();
      expect(list.total).toBe(0);
    });
  });

  describe('banned account', () => {
    it('blocks a banned user at once even though their access token is still valid', async () => {
      const userRepository = moduleFixture.get<UserRepository>(USER_REPOSITORY_TOKEN);
      await userRepository.update(otherId, { status: UserStatus.BANNED });

      expect((await postComment(otherToken, 'Bị khóa rồi')).status).toBe(403);
      expect((await call('POST', `/comments/${UNKNOWN_ID}/like`, { token: otherToken })).status).toBe(403);
    });
  });
});
