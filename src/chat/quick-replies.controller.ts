import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthGuard } from '@thallesp/nestjs-better-auth';
import { QuickReply } from './quick-reply.entity';

const MAX = 30;

function clean(input: any): { title: string; body: string } {
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  const body = typeof input?.body === 'string' ? input.body.trim() : '';
  if (!title || title.length > 60) throw new BadRequestException('Give the reply a name of up to 60 characters.');
  if (!body || body.length > 1000) throw new BadRequestException('Write the reply in up to 1,000 characters.');
  return { title, body };
}

/** Saved answers for the person signed in. Only they see or use them. */
@Controller('chat/quick-replies')
@UseGuards(AuthGuard)
export class QuickRepliesController {
  constructor(@InjectRepository(QuickReply) private repo: Repository<QuickReply>) {}

  @Get()
  list(@Request() req) {
    return this.repo.find({ where: { userId: req.user.id }, order: { createdAt: 'ASC' } });
  }

  @Post()
  async create(@Request() req, @Body() body: any) {
    const data = clean(body);
    if ((await this.repo.count({ where: { userId: req.user.id } })) >= MAX)
      throw new BadRequestException(`You can save up to ${MAX} quick replies. Delete one first.`);
    return this.repo.save(this.repo.create({ ...data, userId: req.user.id }));
  }

  @Patch(':id')
  async update(@Request() req, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    const row = await this.repo.findOne({ where: { id, userId: req.user.id } });
    if (!row) throw new NotFoundException('That quick reply is gone.');
    Object.assign(row, clean(body));
    return this.repo.save(row);
  }

  @Delete(':id')
  async remove(@Request() req, @Param('id', ParseUUIDPipe) id: string) {
    const res = await this.repo.delete({ id, userId: req.user.id });
    if (!res.affected) throw new NotFoundException('That quick reply is gone.');
    return { ok: true };
  }
}
