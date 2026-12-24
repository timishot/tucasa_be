import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { EditPlaceDto, SavePlaceDto } from '@/common/dto/search.dto';
import { SavedPlace } from '@entities/search/saved-place.entity';

export const MAX_PLACES = 3;

/** The places a person goes often. Every query is theirs only. */
@Injectable()
export class SavedPlacesService {
  constructor(@InjectRepository(SavedPlace) private readonly places: Repository<SavedPlace>) {}

  list(userId: string): Promise<SavedPlace[]> {
    return this.places.find({ where: { userId }, order: { createdAt: 'ASC' } });
  }

  async add(userId: string, dto: SavePlaceDto): Promise<SavedPlace> {
    if ((await this.places.countBy({ userId })) >= MAX_PLACES)
      throw new BadRequestException(`You can save ${MAX_PLACES} places. Remove one to add another.`);
    return this.places.save(this.places.create({ ...dto, userId }));
  }

  async edit(userId: string, id: string, dto: EditPlaceDto): Promise<SavedPlace> {
    const place = await this.places.findOneBy({ id, userId });
    if (!place) throw new NotFoundException('Place not found');
    return this.places.save(this.places.merge(place, dto));
  }

  async remove(userId: string, id: string): Promise<void> {
    const { affected } = await this.places.delete({ id, userId });
    if (!affected) throw new NotFoundException('Place not found');
  }
}
