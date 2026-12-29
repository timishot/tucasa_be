// modules/properties/home-edits.ts: what a landlord changes in a home's photos and rooms after TuCasa saw it.
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { mergeMap, type Observable } from 'rxjs';
import { DataSource, type EntityManager } from 'typeorm';
import { Role } from '@/common/enums/role.enum';
import { Property, PropertyStatus as P, type NewPhotos } from '@entities/property/property.entity';

export interface HomeLook {
  status: P;
  verifiedAt: Date | null;
  filledAt: Date | null;
  /** TuCasa has seen it, and the landlord wasn't asked for anything since that needs another visit. */
  visited?: boolean;
  newPhotos: NewPhotos | null;
  photos: string[];
  videos: string[];
  /** Everything about its rooms, as one line to compare. */
  rooms: string;
}

const NOT_ROOMS = `ARRAY['id', 'propertyId', 'createdAt', 'updatedAt', 'description', 'housemateCount', 'housemateGender', 'suitableFor']`;

async function look(m: EntityManager, id: string, lock = false): Promise<HomeLook | null> {
  const [row] = await m.query(
    `SELECT p."status"::text AS "status", p."verifiedAt", p."filledAt", p."newPhotos",
            EXISTS (SELECT 1 FROM "site_visits" v WHERE v."propertyId" = p."id" AND v."status"::text = 'done'
                       AND (NOT p."changesNeedVisit" OR v."endedAt" > p."changesAskedAt")) AS "visited", md."imageUrls", md."photos360", md."floorPlanUrl", md."videoUrl", md."youtubeUrl",
            concat((to_jsonb(s) - ${NOT_ROOMS})::text, (to_jsonb(a) - ${NOT_ROOMS})::text) AS "rooms"
       FROM "property" p LEFT JOIN "media" md ON md."propertyId" = p."id" LEFT JOIN "space_overview" s ON s."propertyId" = p."id" LEFT JOIN "area" a ON a."propertyId" = p."id"
      WHERE p."id" = $1${lock ? ' FOR UPDATE OF p' : ''}`,
    [id],
  );
  if (!row) return null;
  const { imageUrls, photos360, floorPlanUrl, videoUrl, youtubeUrl, ...rest } = row;
  const all = (list: unknown[]) => [...new Set(list.filter((x): x is string => typeof x === 'string' && !!x))];
  return { ...rest, photos: all([...(imageUrls ?? []), ...(photos360 ?? []).map((x: { url?: string }) => x?.url), floorPlanUrl]), videos: all([videoUrl, youtubeUrl]) };
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** What to remember about a change: new photos of a home TuCasa has seen, or that a home we filled in isn't as we left it. */
export function changesToKeep(before: HomeLook, now: HomeLook, byId: string, at = new Date()): Partial<Pick<Property, 'newPhotos' | 'editedAfterFillAt'>> | null {
  const samePhotos = same(before.photos, now.photos) && same(before.videos, now.videos);
  const edited = now.status === P.DRAFT && now.filledAt && (!samePhotos || before.rooms !== now.rooms) ? { editedAfterFillAt: at } : null;
  const live = !!now.verifiedAt && now.status !== P.DRAFT && now.status !== P.PENDING;
  if (samePhotos || (!live && !now.visited)) return edited;
  // Photos nobody has looked at yet stay on the list, unless they were taken away again.
  const fresh = (was: string[], is: string[], waiting: string[] = []) => is.filter((x) => waiting.includes(x) || !was.includes(x));
  const photos = fresh(before.photos, now.photos, now.newPhotos?.photos);
  const videos = fresh(before.videos, now.videos, now.newPhotos?.videos);
  if (!photos.length && !videos.length) return now.newPhotos ? { ...edited, newPhotos: null } : edited;
  return { ...edited, newPhotos: { photos, videos, at: at.toISOString(), byId } };
}

/** Goes on the pages that change a home's photos and rooms. Staff's own changes aren't noted. */
@Injectable()
export class HomeEdits implements NestInterceptor {
  constructor(private readonly ds: DataSource) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const { method, user, params } = context.switchToHttp().getRequest();
    if (method === 'GET' || !user || user.role === Role.ADMIN) return next.handle();
    const id: string = params.propertyId;
    const before = await look(this.ds.manager, id);
    if (!before) return next.handle();
    return next.handle().pipe(
      mergeMap(async (answer) => {
        // One at a time per home: photos arrive several at once.
        await this.ds.transaction(async (m) => {
          const now = await look(m, id, true);
          const keep = now && changesToKeep(before, now, user.id);
          if (keep) await m.update(Property, id, keep as object);
        });
        return answer;
      }),
    );
  }
}
