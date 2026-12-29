import { CallHandler, ExecutionContext, HttpException, HttpStatus, Injectable, NestInterceptor } from '@nestjs/common';
import { finalize, type Observable } from 'rxjs';
import { Role } from '@/common/enums/role.enum';

const MB = 1024 * 1024;
/** Files are held in memory while they're checked, so this is the most of it uploads may use at once. */
export const MOST_AT_ONCE = 800 * MB;
/** The most one person may be sending at once. Staff send every photo of a visit together. */
export const MOST_EACH = { staff: 320 * MB, others: 130 * MB };

/** Runs before any file is read, on every route that takes one. */
@Injectable()
export class UploadRoom implements NestInterceptor {
  private inUse = 0;
  private readonly by = new Map<string, number>();

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest();
    if (!/^multipart\//i.test(req.headers['content-type'] ?? '')) return next.handle();

    const who: string = req.user?.id ?? `ip:${req.ip}`;
    const most = req.user?.role === Role.ADMIN ? MOST_EACH.staff : MOST_EACH.others;
    // Without a size it could be anything, so it takes all the room one person gets.
    const said = Number(req.headers['content-length']);
    const bytes = Number.isFinite(said) && said > 0 ? said : most;
    if (bytes > most) throw new HttpException({ code: 'TOO_BIG', message: 'These files are too big to send together. Send fewer.' }, HttpStatus.PAYLOAD_TOO_LARGE);
    const theirs = this.by.get(who) ?? 0;
    if (theirs + bytes > most) throw new HttpException({ code: 'TOO_MANY', message: 'Wait for your other files to finish, then try again.' }, HttpStatus.TOO_MANY_REQUESTS);
    if (this.inUse + bytes > MOST_AT_ONCE) throw new HttpException({ code: 'BUSY', message: "We're busy right now. Try again in a minute." }, HttpStatus.SERVICE_UNAVAILABLE);

    this.inUse += bytes;
    this.by.set(who, theirs + bytes);
    return next.handle().pipe(
      finalize(() => {
        this.inUse -= bytes;
        const left = (this.by.get(who) ?? 0) - bytes;
        if (left > 0) this.by.set(who, left);
        else this.by.delete(who);
      }),
    );
  }
}
