import { type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthService } from '~application/services/auth.service';
import { AUTH_SERVICE_TOKEN } from '~infrastructure/config/provider-tokens';
import { JwtAuthGuard } from './jwt-auth.guard';

/**
 * Dùng cho route công khai nhưng muốn biết người xem là ai (ví dụ likedByMe):
 * - Không có header Authorization: cho qua, request.user là undefined.
 * - Có header: xử lý như JwtAuthGuard (sai/hết hạn thì 401 để FE tự refresh rồi gọi lại).
 */
@Injectable()
export class OptionalJwtAuthGuard extends JwtAuthGuard {
  constructor(@Inject(AUTH_SERVICE_TOKEN) authService: AuthService) {
    super(authService);
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request.headers.authorization) {
      return true;
    }
    return super.canActivate(context);
  }
}
