import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { ImageRepository } from '~application/repositories/image.repository';
import type { UserOutput, UserRepository } from '~application/repositories/user.repository';
import type { ImageEntity } from '~domain/entities/image.entity';
import { Role, UserStatus } from '~domain/entities/user.entity';
import {
  ConflictException,
  EntityNotFoundException,
  ForbiddenException,
  UnauthorizedException,
} from '~domain/exceptions';
import type { ImageId, UserId } from '~domain/types/branded';
import { UserFacade } from './user.facade';

describe('UserFacade', () => {
  let facade: UserFacade;
  let mockUserRepository: {
    findById: ReturnType<typeof mock>;
    search: ReturnType<typeof mock>;
    count: ReturnType<typeof mock>;
    update: ReturnType<typeof mock>;
    isExistByUsername: ReturnType<typeof mock>;
  };
  let mockImageRepository: { findById: ReturnType<typeof mock>; findByIds: ReturnType<typeof mock> };

  const userId = 'user-1' as UserId;
  const imageId = 'image-1' as ImageId;
  const createdAt = new Date('2026-01-01T00:00:00Z');
  const user: UserOutput = {
    id: userId,
    username: 'john_doe',
    email: 'john@example.com',
    role: Role.ADMIN,
    status: UserStatus.ACTIVE,
    bio: 'Writer',
    avatarId: null,
    createdAt,
    updatedAt: new Date('2026-02-01T00:00:00Z'),
  };
  const userWithAvatar: UserOutput = { ...user, avatarId: imageId };
  const avatarImage: ImageEntity = {
    id: imageId,
    url: 'https://res.cloudinary.com/demo/image/upload/tap-blog/avatar.png',
    alt: 'Avatar',
    remoteKey: 'tap-blog/avatar',
    metadata: { width: 200, height: 200, format: 'png', size: 1000 },
    createdAt,
    updatedAt: null,
  };
  const publicAvatar = { id: imageId, url: avatarImage.url, alt: 'Avatar', metadata: avatarImage.metadata };
  const publicAuthor = { id: userId, username: 'john_doe', bio: 'Writer', avatarId: null, avatar: null, createdAt };
  const PUBLIC_AUTHOR_KEYS = ['avatar', 'avatarId', 'bio', 'createdAt', 'id', 'username'];

  beforeEach(() => {
    mockUserRepository = {
      findById: mock(async () => user),
      search: mock(async () => [user]),
      count: mock(async () => 1),
      update: mock(async () => undefined),
      isExistByUsername: mock(async () => false),
    };
    mockImageRepository = {
      findById: mock(async () => avatarImage),
      findByIds: mock(async () => [avatarImage]),
    };

    facade = new UserFacade(
      mockUserRepository as unknown as UserRepository,
      mockImageRepository as unknown as ImageRepository,
    );
  });

  describe('getAuthor', () => {
    it('returns only the public fields, with avatar null when the user has no avatar', async () => {
      const result = await facade.getAuthor(userId);

      expect(mockUserRepository.findById).toHaveBeenCalledWith(userId);
      expect(result).toEqual(publicAuthor);
      expect(Object.keys(result).sort()).toEqual(PUBLIC_AUTHOR_KEYS);
      expect(mockImageRepository.findById).not.toHaveBeenCalled();
    });

    it('returns the avatar image without remoteKey', async () => {
      mockUserRepository.findById = mock(async () => userWithAvatar);

      const result = await facade.getAuthor(userId);

      expect(mockImageRepository.findById).toHaveBeenCalledWith(imageId);
      expect(result.avatarId).toBe(imageId);
      expect(result.avatar).toEqual(publicAvatar);
      expect(Object.keys(result.avatar ?? {}).sort()).toEqual(['alt', 'id', 'metadata', 'url']);
      expect(JSON.stringify(result)).not.toContain('remoteKey');
    });

    it('returns avatar null when the avatar image row no longer exists', async () => {
      mockUserRepository.findById = mock(async () => userWithAvatar);
      mockImageRepository.findById = mock(async () => null);

      const result = await facade.getAuthor(userId);

      expect(result.avatarId).toBe(imageId);
      expect(result.avatar).toBeNull();
    });

    it('strips sensitive fields even if the repository returns them by mistake', async () => {
      mockUserRepository.findById = mock(async () => ({ ...user, password: '$2b$10$hash' }));

      const result = await facade.getAuthor(userId);

      expect(result).not.toHaveProperty('password');
      expect(result).not.toHaveProperty('email');
      expect(result).not.toHaveProperty('role');
    });

    it('throws EntityNotFoundException when the user does not exist', async () => {
      mockUserRepository.findById = mock(async () => null);

      await expect(facade.getAuthor(userId)).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('search', () => {
    it('maps every user to the public shape and returns the total', async () => {
      const result = await facade.search({ page: 1, limit: 10 });

      expect(mockUserRepository.search).toHaveBeenCalledWith({ page: 1, limit: 10 });
      expect(mockUserRepository.count).toHaveBeenCalledWith({ page: 1, limit: 10 });
      expect(result).toEqual({ data: [publicAuthor], total: 1 });
      expect(mockImageRepository.findByIds).not.toHaveBeenCalled();
    });

    it('loads the avatars of all users with a single query', async () => {
      const otherUser: UserOutput = { ...userWithAvatar, id: 'user-2' as UserId, username: 'jane_doe' };
      mockUserRepository.search = mock(async () => [userWithAvatar, otherUser, user]);
      mockUserRepository.count = mock(async () => 3);

      const result = await facade.search({ page: 1, limit: 10 });

      expect(mockImageRepository.findByIds).toHaveBeenCalledTimes(1);
      expect(mockImageRepository.findByIds).toHaveBeenCalledWith([imageId]);
      expect(mockImageRepository.findById).not.toHaveBeenCalled();
      expect(result.data.map((author) => author.avatar)).toEqual([publicAvatar, publicAvatar, null]);
      expect(JSON.stringify(result)).not.toContain('remoteKey');
    });

    it('returns avatar null for a user whose image row is missing', async () => {
      mockUserRepository.search = mock(async () => [userWithAvatar]);
      mockImageRepository.findByIds = mock(async () => []);

      const result = await facade.search({ page: 1, limit: 10 });

      expect(result.data[0].avatarId).toBe(imageId);
      expect(result.data[0].avatar).toBeNull();
    });
  });

  describe('updateProfile', () => {
    it('updates the username and bio, then returns only the public fields', async () => {
      const result = await facade.updateProfile({ id: userId, username: 'new_name', bio: 'New bio' });

      expect(mockUserRepository.isExistByUsername).toHaveBeenCalledWith('new_name');
      expect(mockUserRepository.update).toHaveBeenCalledWith(userId, { username: 'new_name', bio: 'New bio' });
      expect(Object.keys(result).sort()).toEqual(PUBLIC_AUTHOR_KEYS);
    });

    it('can clear the bio with null', async () => {
      await facade.updateProfile({ id: userId, bio: null });

      expect(mockUserRepository.update).toHaveBeenCalledWith(userId, { bio: null });
    });

    it('does not check uniqueness or write when nothing changes', async () => {
      const result = await facade.updateProfile({ id: userId, username: 'john_doe', bio: 'Writer' });

      expect(mockUserRepository.isExistByUsername).not.toHaveBeenCalled();
      expect(mockUserRepository.update).not.toHaveBeenCalled();
      expect(result).toEqual(publicAuthor);
    });

    it('throws ConflictException when the username is already taken', async () => {
      mockUserRepository.isExistByUsername = mock(async () => true);

      await expect(facade.updateProfile({ id: userId, username: 'taken' })).rejects.toThrow(ConflictException);
      expect(mockUserRepository.update).not.toHaveBeenCalled();
    });

    it('throws UnauthorizedException when the user no longer exists', async () => {
      mockUserRepository.findById = mock(async () => null);

      await expect(facade.updateProfile({ id: userId, bio: 'x' })).rejects.toThrow(UnauthorizedException);
      expect(mockUserRepository.update).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when the account is banned', async () => {
      mockUserRepository.findById = mock(async () => ({ ...user, status: UserStatus.BANNED }));

      await expect(facade.updateProfile({ id: userId, bio: 'x' })).rejects.toThrow(ForbiddenException);
      expect(mockUserRepository.update).not.toHaveBeenCalled();
    });

    it('sets the avatar after checking that the image exists and returns it', async () => {
      // Lần đọc đầu: user chưa có avatar. Lần đọc sau khi update: user đã có avatar.
      mockUserRepository.findById = mock(async () => user);
      mockUserRepository.findById.mockResolvedValueOnce(user).mockResolvedValueOnce(userWithAvatar);

      const result = await facade.updateProfile({ id: userId, avatarId: imageId });

      expect(mockImageRepository.findById).toHaveBeenCalledWith(imageId);
      expect(mockUserRepository.update).toHaveBeenCalledWith(userId, { avatarId: imageId });
      expect(result.avatarId).toBe(imageId);
      expect(result.avatar).toEqual(publicAvatar);
    });

    it('throws EntityNotFoundException when the avatar image does not exist', async () => {
      mockImageRepository.findById = mock(async () => null);

      await expect(facade.updateProfile({ id: userId, avatarId: imageId })).rejects.toThrow(EntityNotFoundException);
      expect(mockUserRepository.update).not.toHaveBeenCalled();
    });

    it('removes the avatar with null without looking up an image', async () => {
      mockUserRepository.findById = mock(async () => user);
      mockUserRepository.findById.mockResolvedValueOnce(userWithAvatar).mockResolvedValueOnce(user);

      const result = await facade.updateProfile({ id: userId, avatarId: null });

      expect(mockImageRepository.findById).not.toHaveBeenCalled();
      expect(mockUserRepository.update).toHaveBeenCalledWith(userId, { avatarId: null });
      expect(result.avatarId).toBeNull();
      expect(result.avatar).toBeNull();
    });

    it('does not write when the avatar is already the requested one, but still returns it', async () => {
      mockUserRepository.findById = mock(async () => userWithAvatar);

      const result = await facade.updateProfile({ id: userId, avatarId: imageId });

      expect(mockUserRepository.update).not.toHaveBeenCalled();
      // Chỉ tra ảnh 1 lần để dựng response, không tra thêm để kiểm tra tồn tại.
      expect(mockImageRepository.findById).toHaveBeenCalledTimes(1);
      expect(result.avatar).toEqual(publicAvatar);
    });
  });
});
