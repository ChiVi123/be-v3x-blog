import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { UserRepository } from '~application/repositories/user.repository';
import { UserStatus } from '~domain/entities/user.entity';
import { ForbiddenException, UnauthorizedException } from '~domain/exceptions';
import { USER_REPOSITORY_TOKEN } from '~infrastructure/config/provider-tokens';

/**
 * Phải chạy SAU JwtAuthGuard: @UseGuards(JwtAuthGuard, ActiveUserGuard)
 *
 * Dùng cho route không đi qua facade có tự kiểm tra người dùng. Guard đọc DB mỗi request,
 * nên user bị khóa hoặc đã bị xóa mất quyền ngay, không phải đợi access token hết hạn.
 * Khác AdminGuard: guard này không đòi quyền admin.
 */
@Injectable()
export class ActiveUserGuard implements CanActivate {
  constructor(@Inject(USER_REPOSITORY_TOKEN) private readonly userRepository: UserRepository) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context.switchToHttp().getRequest<Request>();
    if (!user) {
      throw new UnauthorizedException('Authentication is required');
    }

    const current = await this.userRepository.findById(user.id);
    if (!current) {
      throw new UnauthorizedException('User not found');
    }
    if (current.status === UserStatus.BANNED) {
      throw new ForbiddenException('Account is banned');
    }

    return true;
  }
}
