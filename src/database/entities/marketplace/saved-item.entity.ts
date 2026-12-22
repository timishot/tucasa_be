import { CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Users } from '../auth/user.entity';
import { MarketItem } from './market-item.entity';

/** An item someone tapped the heart on. */
@Entity('saved_item')
export class SavedItem {
  @PrimaryColumn('uuid')
  userId: string;

  @PrimaryColumn('uuid')
  itemId: string;

  @ManyToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: Users;

  @ManyToOne(() => MarketItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'itemId' })
  item?: MarketItem;

  @CreateDateColumn()
  createdAt: Date;
}
