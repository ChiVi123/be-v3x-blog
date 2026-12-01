import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { UserQuery } from '~application/repositories/user.repository';
import type { ImageId } from '~domain/types/branded';

export class SearchUserQueryDto implements UserQuery {
  @IsString()
  @IsOptional()
  query?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number;

  @IsEnum(['id', 'username', 'email', 'createdAt', 'updatedAt'])
  @IsOptional()
  sortBy?: 'id' | 'username' | 'email' | 'createdAt' | 'updatedAt';

  @IsEnum(['asc', 'desc'])
  @IsOptional()
  sortOrder?: 'asc' | 'desc';
}

export class UpdateProfileDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsOptional()
  @MinLength(3)
  @MaxLength(30)
  @Matches(/^[a-zA-Z0-9_-]+$/, {
    message: 'Username can only contain alphanumeric characters, underscores, and hyphens',
  })
  username?: string;

  // Chuỗi rỗng được đổi thành null (xóa bio); null và undefined bỏ qua các kiểm tra còn lại.
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  bio?: string | null;

  // null = gỡ avatar. Ảnh được tải lên trước bằng POST /images rồi gửi id vào đây.
  @IsOptional()
  @IsUUID()
  avatarId?: ImageId | null;
}
