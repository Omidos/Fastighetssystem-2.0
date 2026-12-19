export class ConflictError<T = unknown> extends Error {
  status = 409;
  conflict = true;
  latest: T;

  constructor(message: string, latest: T) {
    super(message);
    this.name = 'ConflictError';
    this.latest = latest;
  }
}
