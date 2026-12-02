import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordRequest {
  // Không áp MinLength cho mật khẩu hiện tại: chỉ cần đúng là đủ.
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  currentPassword: string;

  @IsString()
  @MinLength(6)
  @MaxLength(255)
  newPassword: string;
}
