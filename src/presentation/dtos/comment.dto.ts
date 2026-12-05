import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import type { PostId } from '~domain/types/branded';

export class ListCommentQueryDto {
  @IsUUID()
  postId: PostId;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 10;

  @IsEnum(['asc', 'desc'])
  @IsOptional()
  sortOrder?: 'asc' | 'desc';
}

export class CreateCommentDto {
  @IsUUID()
  postId: PostId;

  // Trim trước khi kiểm tra: toàn khoảng trắng thành chuỗi rỗng nên bị IsNotEmpty chặn.
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  content: string;
}
