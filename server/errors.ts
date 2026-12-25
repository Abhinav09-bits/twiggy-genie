/** An expected failure: `code` is stable for programs, `message` is written for people. */
export class AppError extends Error {
  constructor(public code: string, message: string, public status = 400, public details?: Record<string, unknown>) {
    super(message);
  }
}
