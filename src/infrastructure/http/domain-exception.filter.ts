import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { InvalidCursorError } from '../../application/queries/cursor.js';
import { InvalidAuditEventError } from '../../domain/errors.js';

/** Maps domain errors to HTTP 400 without leaking stack traces. */
@Catch(InvalidAuditEventError, InvalidCursorError)
export class DomainExceptionFilter implements ExceptionFilter {
  catch(error: InvalidAuditEventError | InvalidCursorError, host: ArgumentsHost): void {
    const response = host
      .switchToHttp()
      .getResponse<{ status(code: number): { json(body: unknown): void } }>();
    response.status(400).json({
      statusCode: 400,
      message: error.message,
      issues: error instanceof InvalidAuditEventError ? error.issues : undefined,
    });
  }
}
