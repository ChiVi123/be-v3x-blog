import type { ImageEntity } from '~domain/entities/image.entity';
import type { ImageId } from '~domain/types/branded';

export interface ImageRepository {
  create(image: ImageInsertInput): Promise<ImageEntity>;
  findById(id: ImageId): Promise<ImageEntity | null>;
  findByIds(ids: ImageId[]): Promise<ImageEntity[]>;
}

export type ImageInsertInput = Omit<ImageEntity, 'id' | 'createdAt' | 'updatedAt'>;
// Chỉ các trường ảnh an toàn để công khai (không có remoteKey).
export type PublicImage = Pick<ImageEntity, 'id' | 'url' | 'alt' | 'metadata'>;
