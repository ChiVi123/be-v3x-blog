import type { ImageRepository, PublicImage } from '~application/repositories/image.repository';
import type {
  PublicAuthor,
  UserOutput,
  UserQuery,
  UserRepository,
  UserUpdateInput,
} from '~application/repositories/user.repository';
import type { ImageEntity } from '~domain/entities/image.entity';
import { UserStatus } from '~domain/entities/user.entity';
import {
  ConflictException,
  EntityNotFoundException,
  ForbiddenException,
  UnauthorizedException,
} from '~domain/exceptions';
import type { ImageId, UserId } from '~domain/types/branded';

export type UpdateProfileParams = {
  id: UserId;
  username?: string;
  bio?: string | null;
  avatarId?: ImageId | null;
};

// Whitelist: chỉ những trường an toàn để hiển thị công khai (không remoteKey).
function toPublicImage(image: ImageEntity): PublicImage {
  return { id: image.id, url: image.url, alt: image.alt, metadata: image.metadata };
}

// Whitelist: chỉ những trường an toàn để hiển thị công khai (không email, role, password).
// Chọn từng trường thay vì loại trừ, để trường mới thêm vào user sau này không vô tình bị lộ.
function toPublicAuthor(user: UserOutput, avatar: PublicImage | null): PublicAuthor {
  return {
    id: user.id,
    username: user.username,
    bio: user.bio,
    avatarId: user.avatarId,
    avatar,
    createdAt: user.createdAt,
  };
}

export class UserFacade {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly imageRepository: ImageRepository,
  ) {}

  async getAuthor(userId: UserId): Promise<PublicAuthor> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new EntityNotFoundException('User', userId);
    }
    return toPublicAuthor(user, await this.findAvatar(user.avatarId));
  }

  async search(query: UserQuery) {
    const [users, total] = await Promise.all([this.userRepository.search(query), this.userRepository.count(query)]);
    const avatars = await this.findAvatarMap(users);
    const data = users.map((user) => toPublicAuthor(user, user.avatarId ? (avatars.get(user.avatarId) ?? null) : null));
    return { data, total };
  }

  // `id` là người đang đăng nhập; chỉ được sửa hồ sơ của chính mình.
  async updateProfile({ id, username, bio, avatarId }: UpdateProfileParams): Promise<PublicAuthor> {
    const user = await this.userRepository.findById(id);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    if (user.status === UserStatus.BANNED) {
      throw new ForbiddenException('Account is banned');
    }

    const patch: UserUpdateInput = {};
    if (username !== undefined && username !== user.username) {
      if (await this.userRepository.isExistByUsername(username)) {
        throw new ConflictException('Username already taken');
      }
      patch.username = username;
    }
    if (bio !== undefined && bio !== user.bio) {
      patch.bio = bio;
    }
    if (avatarId !== undefined && avatarId !== user.avatarId) {
      // null nghĩa là gỡ avatar, không cần kiểm tra ảnh.
      if (avatarId !== null && !(await this.imageRepository.findById(avatarId))) {
        throw new EntityNotFoundException('Image', avatarId);
      }
      patch.avatarId = avatarId;
    }

    // Không có gì đổi thì không ghi DB.
    if (Object.keys(patch).length === 0) {
      return toPublicAuthor(user, await this.findAvatar(user.avatarId));
    }

    await this.userRepository.update(id, patch);
    const updated = await this.userRepository.findById(id);
    if (!updated) {
      throw new EntityNotFoundException('User', id);
    }
    return toPublicAuthor(updated, await this.findAvatar(updated.avatarId));
  }

  private async findAvatar(avatarId: ImageId | null): Promise<PublicImage | null> {
    if (!avatarId) {
      return null;
    }
    const image = await this.imageRepository.findById(avatarId);
    return image ? toPublicImage(image) : null;
  }

  // Lấy ảnh của cả danh sách bằng 1 truy vấn (tránh N+1).
  private async findAvatarMap(users: UserOutput[]): Promise<Map<ImageId, PublicImage>> {
    const ids = [...new Set(users.map((user) => user.avatarId).filter((id): id is ImageId => id !== null))];
    if (ids.length === 0) {
      return new Map();
    }
    const images = await this.imageRepository.findByIds(ids);
    return new Map(images.map((image) => [image.id, toPublicImage(image)]));
  }
}
