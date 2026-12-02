import { DomainException } from './base.exception';

export class IncorrectPasswordException extends DomainException {
  readonly code = 'INCORRECT_PASSWORD';

  constructor(message = 'Current password is incorrect') {
    super(message);
  }
}
