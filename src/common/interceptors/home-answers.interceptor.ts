import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { map, type Observable } from 'rxjs';
import { toRunnersHome } from '@/common/utils/public-views';
import { Property } from '@entities/property/property.entity';

/** Any answer that is a whole home leaves here with only what that person may see. */
@Injectable()
export class HomeAnswers implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { user } = context.switchToHttp().getRequest();
    return next.handle().pipe(map((answer) => (answer instanceof Property && user ? toRunnersHome(answer, user) : answer)));
  }
}

/** One part of a home, such as its photos, goes out without the home itself. */
@Injectable()
export class HomePartAnswers implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((answer) => {
        if (!answer || typeof answer !== 'object' || !('property' in answer)) return answer;
        const { property: _home, ...part } = answer as Record<string, unknown>;
        return part;
      }),
    );
  }
}
