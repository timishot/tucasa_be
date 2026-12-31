import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { Users } from '@database/entities';
import { Booking, BookingStatus, type RequestDocument } from '@entities/booking/booking.entity';
import { DOCUMENT_NAMES, type AskAgainDto, type AskForDocumentDto, type SentDocumentDto, type SentFileDto } from '@/common/dto/booking.dto';
import { personName } from '@/common/utils/format';
import { AgentNoticesService } from '@/modules/agents/agent-notices.service';
import { AgentsService } from '@/modules/agents/agents.service';
import { DocumentsService } from '@/modules/minio/documents.service';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';

/** Documents only change while the request is open. */
const OPEN = [BookingStatus.PENDING, BookingStatus.CONFIRMED];

/** Asking a tenant for a document again, and the tenant sending it. */
@Injectable()
export class RequestDocumentsService {
  constructor(
    private readonly ds: DataSource,
    private readonly agents: AgentsService,
    private readonly news: TenantNewsService,
    private readonly files: DocumentsService,
    private readonly agentNotices: AgentNoticesService,
  ) {}

  /** A document sent with a new request, with what the file really is. */
  async received(tenantId: string, { name, type, url, fileName }: SentDocumentDto) {
    return { name, type, url, file: await this.fileAt(tenantId, { url, fileName }, name) };
  }

  /** A link to one of them that soon stops working, for someone who may see this request's documents. */
  link(booking: Pick<Booking, 'documents'>, documentId: string): Promise<string> {
    return this.files.open(booking.documents?.find((d) => d.id === documentId)?.url);
  }

  /** Only a file this tenant uploaded to our private store, where its kind was checked. */
  private async fileAt(tenantId: string, { url, fileName }: SentFileDto, document: string): Promise<NonNullable<RequestDocument['file']>> {
    const it = await this.files.theirs(url, tenantId);
    if (!it) throw new BadRequestException({ code: 'DOCUMENT_GONE', message: `Your ${document.toLowerCase()} didn't upload properly. Choose it again.` });
    return { name: fileName ?? null, ...it };
  }

  /** Whoever answers the request: the agent on a home an agent looks after, otherwise the landlord. */
  private async assertAnswers(bookingId: string, by: Users): Promise<void> {
    const b = await this.ds.getRepository(Booking).findOne({ where: { id: bookingId }, relations: ['property', 'property.landlord'] });
    if (!b) throw new NotFoundException('Booking not found');
    const agent = await this.agents.agentLookingAfter(b.propertyId);
    const answers = agent ? agent.userId === by.id || (await this.agents.canAgentDo(by.id, b.propertyId, 'bookings')) : b.property.landlord?.userId === by.id;
    if (!answers) {
      if (agent && b.property.landlord?.userId === by.id) throw new ForbiddenException(`${agent.name ?? 'Your agent'} answers requests for this home. Ask them to ask for it.`);
      throw new NotFoundException('Booking not found');
    }
  }

  /** For something that didn't come with the request. */
  async ask(bookingId: string, by: Users, dto: AskForDocumentDto): Promise<void> {
    await this.assertAnswers(bookingId, by);
    const name = DOCUMENT_NAMES[dto.type];
    await this.ds.transaction(async (m) => {
      const b = await this.open(m, bookingId);
      if (b.documents?.some((d) => d.type === dto.type) || b.documentsAsked.some((d) => d.type === dto.type))
        throw new ConflictException('It was already sent or asked for');
      const asked = { id: randomUUID(), name, type: dto.type, note: dto.note?.trim() || null, at: new Date().toISOString(), byName: personName(by) };
      await m.update(Booking, bookingId, { documentsAsked: [...b.documentsAsked, asked] });
    });
    void this.news.documentAskedFor(bookingId, by.id, name, dto.note?.trim());
  }

  async askAgain(bookingId: string, documentId: string, by: Users, dto: AskAgainDto): Promise<void> {
    await this.assertAnswers(bookingId, by);
    const doc = await this.change(bookingId, documentId, (d) => ({ ...d, askedAgain: { why: dto.why, note: dto.note || null, at: new Date().toISOString(), byName: personName(by) } }));
    void this.news.documentAskedAgain(bookingId, by.id, doc.name, dto.why, dto.note);
  }

  async sendAgain(bookingId: string, documentId: string, tenantId: string, dto: SentFileDto): Promise<void> {
    const file = await this.fileAt(tenantId, dto, 'document');
    const first = await this.sendAsked(bookingId, documentId, tenantId, dto.url, file);
    if (first) return void this.agentNotices.notifyDocumentSent(bookingId, first, false);
    const doc = await this.change(
      bookingId,
      documentId,
      (d) => {
        if (!d.askedAgain) throw new ConflictException('Nobody has asked for this document again');
        return { ...d, url: dto.url, file, uploadedAt: new Date(), askedAgain: null };
      },
      tenantId,
    );
    void this.agentNotices.notifyDocumentSent(bookingId, doc.name);
  }

  /** Moves something they were asked for to what they've sent. Null when it isn't one of those. */
  private sendAsked(bookingId: string, documentId: string, tenantId: string, url: string, file: RequestDocument['file']): Promise<string | null> {
    return this.ds.transaction(async (m) => {
      const b = await this.open(m, bookingId, tenantId);
      const asked = b.documentsAsked.find((d) => d.id === documentId);
      if (!asked) return null;
      await m.update(Booking, bookingId, {
        documents: [...(b.documents ?? []), { id: asked.id, name: asked.name, type: asked.type, url, uploadedAt: new Date(), file }],
        documentsAsked: b.documentsAsked.filter((d) => d.id !== documentId),
      });
      return asked.name;
    });
  }

  /** The request, held still while its documents change, if they still can. */
  private async open(m: EntityManager, bookingId: string, tenantId?: string): Promise<Booking> {
    const b = await m.findOne(Booking, { where: { id: bookingId, ...(tenantId && { userId: tenantId }) }, lock: { mode: 'pessimistic_write' } });
    if (!b) throw new NotFoundException('Booking not found');
    if (!OPEN.includes(b.status)) throw new ConflictException('This request has closed');
    return b;
  }

  /** One document at a time, so two answers at once don't undo each other. */
  private change(bookingId: string, documentId: string, to: (d: RequestDocument) => RequestDocument, tenantId?: string): Promise<RequestDocument> {
    return this.ds.transaction(async (m) => {
      const b = await this.open(m, bookingId, tenantId);
      const old = b.documents?.find((d) => d.id === documentId);
      if (!old) throw new NotFoundException('Document not found');
      const changed = to(old);
      await m.update(Booking, bookingId, { documents: b.documents.map((d) => (d.id === documentId ? changed : d)) });
      return changed;
    });
  }
}
