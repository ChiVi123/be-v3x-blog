import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { CategoryRepository } from '~application/repositories/category.repository';
import type { ImageRepository } from '~application/repositories/image.repository';
import type { PostRepository } from '~application/repositories/post.repository';
import type { UserRepository } from '~application/repositories/user.repository';
import { PostStatus } from '~domain/entities/post.entity';
import { Role } from '~domain/entities/user.entity';
import { AppConfigService } from '~infrastructure/config/env';
import {
  CATEGORY_REPOSITORY_TOKEN,
  IMAGE_REPOSITORY_TOKEN,
  POST_REPOSITORY_TOKEN,
  USER_REPOSITORY_TOKEN,
} from '~infrastructure/config/provider-tokens';
import { DatabaseModule } from '~infrastructure/database/database.module';
import { AppModule } from '../../src/app.module';
import { configureApplication } from '../../src/app.setup';
import { DB_CLEANUP_TOKEN, TestDatabaseModule } from '../utils/test-database.module';

const PASSWORD = 'password123';
const EMAIL_A = 'profile_a@example.com';
const EMAIL_B = 'profile_b@example.com';
const UNKNOWN_ID = '123e4567-e89b-42d3-a456-426614174000';
const REMOTE_KEY = 'tap-blog/profile-avatar';
const AVATAR_URL = 'https://res.cloudinary.com/demo/image/upload/profile-avatar.png';
const PUBLIC_AUTHOR_KEYS = ['avatar', 'avatarId', 'bio', 'createdAt', 'id', 'username'];
const PUBLIC_IMAGE_KEYS = ['alt', 'id', 'metadata', 'url'];

describe('Profile (e2e)', () => {
  let app: INestApplication;
  let moduleFixture: TestingModule;
  let serverUrl: string;
  let userAId: string;
  let imageId: string;
  let postSlug: string;
  let tokenA: string;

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

  function expectNoRemoteKey(text: string) {
    expect(text).not.toContain('remoteKey');
    expect(text).not.toContain(REMOTE_KEY);
  }

  function expectPublicAvatar(avatar: Record<string, unknown>) {
    expect(Object.keys(avatar).sort()).toEqual(PUBLIC_IMAGE_KEYS);
    expect(avatar.id).toBe(imageId);
    expect(avatar.url).toBe(AVATAR_URL);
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
    const imageRepository = moduleFixture.get<ImageRepository>(IMAGE_REPOSITORY_TOKEN);
    const postRepository = moduleFixture.get<PostRepository>(POST_REPOSITORY_TOKEN);
    const bcrypt = await import('bcrypt');
    const password = await bcrypt.hash(PASSWORD, 10);
    const base = { password, avatarId: null, bio: null, role: Role.USER };

    const userA = await userRepository.create({ ...base, username: 'profile_a', email: EMAIL_A });
    await userRepository.create({ ...base, username: 'profile_b', email: EMAIL_B });
    userAId = userA.id;

    const category = await categoryRepository.create({ name: 'Profile Tests', slug: 'profile-tests' });
    const image = await imageRepository.create({
      remoteKey: REMOTE_KEY,
      url: AVATAR_URL,
      alt: 'Profile avatar',
      metadata: { width: 200, height: 200, format: 'png', size: 1000 },
    });
    imageId = image.id;

    const post = await postRepository.create({
      title: 'Profile test post',
      slug: 'profile-test-post',
      content: 'This content is definitely longer than twenty characters.',
      authorId: userA.id,
      categoryId: category.id,
      thumbnailId: image.id,
      status: PostStatus.PUBLISHED,
      publishedAt: new Date(),
    });
    postSlug = post.slug;

    tokenA = await login(EMAIL_A);
  }, 30000);

  afterAll(async () => {
    const cleanup = moduleFixture?.get<{ close: () => Promise<void> }>(DB_CLEANUP_TOKEN);
    await cleanup?.close();
    await app?.close();
  }, 30000);

  describe('PATCH /users/me', () => {
    it('returns 401 without an access token', async () => {
      const response = await call('PATCH', '/users/me', { body: { bio: 'Hello' } });

      expect(response.status).toBe(401);
    });

    it('returns 400 when the body contains non-whitelisted fields', async () => {
      const response = await call('PATCH', '/users/me', { token: tokenA, body: { role: 'admin' } });

      expect(response.status).toBe(400);
    });

    it('returns 400 for an invalid username or a non-UUID avatarId', async () => {
      const badUsername = await call('PATCH', '/users/me', { token: tokenA, body: { username: 'a b' } });
      const badAvatar = await call('PATCH', '/users/me', { token: tokenA, body: { avatarId: 'not-a-uuid' } });

      expect(badUsername.status).toBe(400);
      expect(badAvatar.status).toBe(400);
    });

    it('returns 409 when the username is already taken', async () => {
      const response = await call('PATCH', '/users/me', { token: tokenA, body: { username: 'profile_b' } });

      expect(response.status).toBe(409);
    });

    it('returns 404 when the avatar image does not exist', async () => {
      const response = await call('PATCH', '/users/me', { token: tokenA, body: { avatarId: UNKNOWN_ID } });

      expect(response.status).toBe(404);
    });

    it('updates the bio and returns only the public author fields', async () => {
      const response = await call('PATCH', '/users/me', { token: tokenA, body: { bio: '  Hello  ' } });

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(Object.keys(body).sort()).toEqual(PUBLIC_AUTHOR_KEYS);
      expect(body.bio).toBe('Hello');
      expect(body.avatar).toBeNull();
    });

    it('turns an empty bio into null', async () => {
      const response = await call('PATCH', '/users/me', { token: tokenA, body: { bio: '   ' } });

      expect(response.status).toBe(200);
      expect((await response.json()).bio).toBeNull();
    });
  });

  describe('setting an avatar', () => {
    it('returns the avatar image with only public fields', async () => {
      const response = await call('PATCH', '/users/me', { token: tokenA, body: { avatarId: imageId } });

      expect(response.status).toBe(200);
      const text = await response.text();
      expectNoRemoteKey(text);
      const body = JSON.parse(text);
      expect(body.avatarId).toBe(imageId);
      expectPublicAvatar(body.avatar);
    });

    it('shows the avatar in GET /users/:id without remoteKey', async () => {
      const response = await call('GET', `/users/${userAId}`);

      expect(response.status).toBe(200);
      const text = await response.text();
      expectNoRemoteKey(text);
      expectPublicAvatar(JSON.parse(text).avatar);
    });

    it('shows the avatar in GET /users/search without remoteKey, and null for users without one', async () => {
      const response = await call('GET', '/users/search?page=1&limit=10');

      expect(response.status).toBe(200);
      const text = await response.text();
      expectNoRemoteKey(text);
      const body = JSON.parse(text);
      const byName = (username: string) =>
        body.data.find((author: { username: string }) => author.username === username);
      expectPublicAvatar(byName('profile_a').avatar);
      expect(byName('profile_b').avatar).toBeNull();
    });

    it('shows the author avatar in GET /posts/detail/:slug and GET /posts/all without remoteKey', async () => {
      const detail = await call('GET', `/posts/detail/${postSlug}`);
      const detailText = await detail.text();
      expect(detail.status).toBe(200);
      expectNoRemoteKey(detailText);
      expect(Object.keys(JSON.parse(detailText).author).sort()).toEqual(PUBLIC_AUTHOR_KEYS);
      expectPublicAvatar(JSON.parse(detailText).author.avatar);

      const list = await call('GET', '/posts/all?page=1&limit=10');
      const listText = await list.text();
      expect(list.status).toBe(200);
      expectNoRemoteKey(listText);
      expectPublicAvatar(JSON.parse(listText).data[0].author.avatar);
    });
  });

  describe('removing the avatar', () => {
    it('sets avatar and avatarId to null, and the public endpoint agrees', async () => {
      const response = await call('PATCH', '/users/me', { token: tokenA, body: { avatarId: null } });

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.avatarId).toBeNull();
      expect(body.avatar).toBeNull();

      const publicResponse = await call('GET', `/users/${userAId}`);
      const publicBody = await publicResponse.json();
      expect(publicBody.avatarId).toBeNull();
      expect(publicBody.avatar).toBeNull();
    });
  });

  describe('PATCH /auth/password', () => {
    const PW_EMAIL = 'profile_pw@example.com';
    const OLD_PASSWORD = 'old_password_1';
    const NEW_PASSWORD = 'new_password_2';
    let pwToken: string;
    let pwCookie: string;

    function loginAs(email: string, password: string) {
      return fetch(`${serverUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Bun-E2E-Agent/1.0' },
        body: JSON.stringify({ email, password }),
      });
    }

    beforeAll(async () => {
      const register = await call('POST', '/auth/register', {
        body: { email: PW_EMAIL, password: OLD_PASSWORD, username: 'profile_pw' },
      });
      expect(register.status).toBe(201);

      const loginResponse = await loginAs(PW_EMAIL, OLD_PASSWORD);
      pwToken = (await loginResponse.json()).accessToken;
      pwCookie = (loginResponse.headers.get('set-cookie') ?? '').split(';')[0];
    });

    it('returns 401 without an access token', async () => {
      const response = await call('PATCH', '/auth/password', {
        body: { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
      });

      expect(response.status).toBe(401);
    });

    it('returns 400 when the new password is too short', async () => {
      const response = await call('PATCH', '/auth/password', {
        token: pwToken,
        body: { currentPassword: OLD_PASSWORD, newPassword: '12345' },
      });

      expect(response.status).toBe(400);
    });

    it('returns 400 when the body contains non-whitelisted fields', async () => {
      const response = await call('PATCH', '/auth/password', {
        token: pwToken,
        body: { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD, role: 'admin' },
      });

      expect(response.status).toBe(400);
    });

    it('returns 400 INCORRECT_PASSWORD (not 401) when the current password is wrong', async () => {
      const response = await call('PATCH', '/auth/password', {
        token: pwToken,
        body: { currentPassword: 'wrong_password_9', newPassword: NEW_PASSWORD },
      });

      expect(response.status).toBe(400);
      expect((await response.json()).code).toBe('INCORRECT_PASSWORD');
    });

    it('changes the password, answers 204 and clears the refresh cookie', async () => {
      const response = await call('PATCH', '/auth/password', {
        token: pwToken,
        body: { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
      });

      expect(response.status).toBe(204);
      expect(response.headers.get('set-cookie')).toContain('refresh-token=;');
    });

    it('invalidates the old refresh token because every session was deleted', async () => {
      const response = await fetch(`${serverUrl}/auth/refresh`, { method: 'POST', headers: { Cookie: pwCookie } });

      expect(response.status).toBe(401);
    });

    it('rejects the old password and accepts the new one at login', async () => {
      expect((await loginAs(PW_EMAIL, OLD_PASSWORD)).status).toBe(401);
      expect((await loginAs(PW_EMAIL, NEW_PASSWORD)).status).toBe(200);
    });
  });
});
