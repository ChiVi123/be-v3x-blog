import { Module } from '@nestjs/common';
import { UserFacade } from '~application/facades/user.facade';
import type { ImageRepository } from '~application/repositories/image.repository';
import type { UserRepository } from '~application/repositories/user.repository';
import { IMAGE_REPOSITORY_TOKEN, USER_REPOSITORY_TOKEN } from '~infrastructure/config/provider-tokens';
import { UserController } from '~presentation/controllers/user.controller';

@Module({
  controllers: [UserController],
  providers: [
    {
      provide: UserFacade,
      useFactory: (userRepo: UserRepository, imageRepo: ImageRepository) => new UserFacade(userRepo, imageRepo),
      inject: [USER_REPOSITORY_TOKEN, IMAGE_REPOSITORY_TOKEN],
    },
  ],
})
export class UserModule {}
