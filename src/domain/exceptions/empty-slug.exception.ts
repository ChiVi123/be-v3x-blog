import { DomainException } from './base.exception';

export class EmptySlugException extends DomainException {
  readonly code = 'EMPTY_SLUG';

  constructor(message = 'Value must contain letters or numbers') {
    super(message);
  }
}
