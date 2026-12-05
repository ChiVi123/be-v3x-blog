export interface BaseEntity<T> {
  id: T;
  createdAt: Date;
  updatedAt: Date | null | undefined;
}
