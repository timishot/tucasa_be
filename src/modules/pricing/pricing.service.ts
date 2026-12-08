import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PricingSettings } from '@entities/payments';
import { Users } from '@database/entities';

export interface PricingView {
  serviceFeePct: number;
  updatedAt: Date | null;
  updatedBy: { id: string; name: string | null } | null;
}

@Injectable()
export class PricingService {
  constructor(
    @InjectRepository(PricingSettings)
    private readonly repo: Repository<PricingSettings>,
  ) {}

  async settings(): Promise<PricingSettings> {
    return (
      (await this.repo.findOne({ where: { id: 1 } })) ??
      (await this.repo.save(this.repo.create({ id: 1, serviceFeePct: 10 })))
    );
  }

  /** TuCasa's service fee as a fraction of the rent, e.g. 0.1 for 10%. */
  async serviceFeeRate(): Promise<number> {
    return Number((await this.settings()).serviceFeePct) / 100;
  }

  /** What anyone may see: the fee tenants pay. */
  async publicView() {
    const s = await this.settings();
    return { serviceFeePct: Number(s.serviceFeePct) };
  }

  async adminView(): Promise<PricingView> {
    const s = await this.settings();
    let updatedBy: PricingView['updatedBy'] = null;
    if (s.updatedBy) {
      const u = await this.repo.manager.getRepository(Users).findOne({ where: { id: s.updatedBy } });
      updatedBy = { id: s.updatedBy, name: u?.name ?? null };
    }
    return {
      serviceFeePct: Number(s.serviceFeePct),
      updatedAt: s.updatedBy ? s.updatedAt : null,
      updatedBy,
    };
  }

  async update(adminId: string, dto: { serviceFeePct: number }) {
    const s = await this.settings();
    s.serviceFeePct = Math.round(dto.serviceFeePct * 100) / 100;
    s.updatedBy = adminId;
    await this.repo.save(s);
    return this.adminView();
  }
}
