import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, IsNull, Not } from 'typeorm';
import { Users } from '@database/entities';
import { Landlord } from '@entities/landlord/landlord.entity';
import { LandlordVerification, VerificationStatus } from '@entities/landlord/landlord-verification.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { SiteVisit, SiteVisitStatus } from '@entities/site-visit/site-visit.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { personName } from '@/common/utils/format';
import type { UploadedDocument } from '@/common/utils/file-type';
import { siteUrl } from '@/common/utils/site';
import { MailService } from '@/modules/mail/mail.service';
import { PrivatePhotosService } from '@/modules/minio/private-photos.service';
import { allAnswered } from '@/modules/living/living-rules';
import { theHome } from '@/modules/notifications/notification-words';
import { ListForMeService } from '@/modules/properties/list-for-me.service';
import { ListingFlowService } from '@/modules/properties/listing-flow.service';
import { PayoutAccountsService } from '@/modules/payout-accounts/payout-accounts.service';
import { PaystackService, STAFF_LOOKUPS_A_DAY } from '@/modules/providers/paystack/paystack.service';
import { StaffService } from '@/modules/staff/staff.service';
import { nameMatches } from '@/modules/staff-money/bank-changes.service';
import { TwilioService } from '@/modules/twilio/twilio.service';
import { VerificationService } from '@/modules/verification/verification.service';
import type { VisitBankDto, VisitIdDto } from '@/common/dto/site-visit.dto';

const HOME = ['property', 'property.landlord', 'property.landlord.user', 'property.media'];

/** A visit to fill in a home with its landlord ("List it for me"), up to the moment they say yes. */
@Injectable()
export class ListingVisitService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly listings: ListingFlowService,
    private readonly forMe: ListForMeService,
    private readonly checks: VerificationService,
    private readonly paystack: PaystackService,
    private readonly photos: PrivatePhotosService,
    private readonly texts: TwilioService,
    private readonly mail: MailService,
    private readonly accounts: PayoutAccountsService,
  ) {}

  private visits = () => this.ds.getRepository(SiteVisit);
  private homes = () => this.ds.getRepository(Property);

  /** The listing visit I'm on. */
  private async mine(user: Users, id: string): Promise<{ me: StaffMember; v: SiteVisit; home: Property }> {
    const [me, v] = [await this.staff.of(user), await this.visits().findOne({ where: { id }, relations: HOME })];
    if (!v || v.kind !== 'listing') throw new NotFoundException('Visit not found');
    if (v.staffId !== me.userId) throw new ConflictException('Someone else is going on this visit now');
    if (v.status !== SiteVisitStatus.STARTED) throw new ConflictException(v.status === SiteVisitStatus.DONE ? 'This visit is already done' : 'Start the visit first');
    return { me, v, home: v.property! };
  }

  async view(user: Users, id: string) {
    const v = await this.visits().findOne({ where: { id }, relations: HOME });
    if (!v || v.kind !== 'listing') throw new NotFoundException('Visit not found');
    const me = await this.staff.of(user);
    if (v.staffId !== me.userId) await this.staff.must(user, 'home_checks', v.zoneId);
    const home = v.property!;
    const landlord = home.landlord;
    const [id_, checks] = await Promise.all([this.ds.getRepository(LandlordVerification).findOneBy({ landlordId: landlord.id }), this.listings.landlordChecks(home)]);
    const name = personName(landlord.user) ?? 'The landlord';
    const sent = id_?.identityVerificationStatus;
    return {
      id: v.id,
      status: v.status,
      mine: v.staffId === me.userId,
      startedAt: v.startedAt,
      landlord: { id: landlord.id, userId: landlord.userId, name, firstName: landlord.user?.firstName ?? name, phone: landlord.user?.phoneNumber ?? null, phoneChecked: checks.phone },
      identity: {
        step: sent === VerificationStatus.VERIFIED ? 'passed' : sent === VerificationStatus.REJECTED ? 'failed' : id_?.identityDocumentUrl ? 'waiting' : 'none',
        document: id_?.identityDocumentType ?? null,
        reason: id_?.rejectionReason ?? null,
        photo: id_?.personPhoto ? (await this.photos.links([id_.personPhoto]))[0] : null,
        photoAt: id_?.personPhotoAt ?? null,
      },
      bank: landlord.payoutAccountNumber ? { bankName: landlord.payoutBankName, last4: landlord.payoutAccountNumber.slice(-4), accountName: landlord.payoutAccountName, matches: nameMatches(name, landlord.payoutAccountName ?? '') } : null,
      bankWaiting: landlord.payoutAccountNumber ? null : await this.accounts.openAtVisit(landlord.userId),
      home: { id: home.id, status: home.status, name: theHome(home), address: home.address, price: Number(home.price) || 0, photos: home.media?.imageUrls?.length ?? 0, hasPin: home.latitude != null && home.longitude != null },
      missing: this.missing(home),
      sentAt: home.filledAt,
      waitingForYesSince: home.forYesSince,
      textedAt: home.yesTextedAt,
      changesAsked: home.changesAsked,
      live: home.status === PropertyStatus.PUBLISHED,
    };
  }

  private missing(home: Property): string[] {
    return [!home.listingType && 'the kind of home', !(Number(home.price) > 0) && 'the rent', !home.media?.imageUrls?.length && 'photos', home.latitude == null && 'the spot on the map', !allAnswered(home.living) && 'light, heavy rain and water'].filter((x): x is string => !!x);
  }

  /** Their ID and a photo of them, taken there. Support checks both. */
  async identity(user: Users, id: string, dto: VisitIdDto, document?: UploadedDocument, person?: UploadedDocument) {
    const { me, home } = await this.mine(user, id);
    const landlordId = home.landlordId;
    const now = await this.checks.findByLandlordId(landlordId);
    if (now?.identityVerificationStatus === VerificationStatus.VERIFIED) throw new ConflictException('Their ID has already passed');
    if (!person) throw new BadRequestException('Take their photo too');
    const [photo] = await this.photos.keep(`landlord-photo/${landlordId}`, [person]);
    try {
      await this.checks.submitIdentityVerification(landlordId, { documentType: dto.documentType }, document);
    } catch (err) {
      await this.photos.remove([photo]);
      throw err;
    }
    await this.ds.getRepository(LandlordVerification).update({ landlordId }, { personPhoto: photo, personPhotoAt: new Date(), personPhotoById: me.userId });
    if (now?.personPhoto) await this.photos.remove([now.personPhoto]);
    await this.staff.log(me, { did: `Took ${personName(home.landlord.user)}'s ID and photo at the visit`, itemType: 'landlord', itemId: landlordId, item: personName(home.landlord.user), zoneId: home.zoneId });
    return this.view(user, id);
  }

  /** Where they're paid. Only for someone who has no account yet, and nothing is saved until they read us the code we send them. */
  async bank(user: Users, id: string, dto: VisitBankDto) {
    const { me, home } = await this.mine(user, id);
    const landlord = home.landlord;
    if (landlord.payoutAccountNumber) throw new ConflictException('They already have an account. They can change it from their own page, or Support can help.');
    const bank = await this.paystack.verifyBankAccount(dto.accountNumber, dto.bankCode, user.id, STAFF_LOOKUPS_A_DAY).catch((err) => {
      if (err instanceof HttpException) throw err;
      throw new BadRequestException("We couldn't find that account. Check the number and the bank.");
    });
    if (!nameMatches(personName(landlord.user), bank.accountName)) throw new BadRequestException({ code: 'NAME_DIFFERENT', message: `This account is in the name of ${bank.accountName}. It has to be in their own name.` });
    await this.accounts.askAtVisit(landlord.userId, bank, me.userId);
    return this.view(user, id);
  }

  /** The landlord didn't get the code. */
  async bankCode(user: Users, id: string) {
    const { home } = await this.mine(user, id);
    await this.accounts.againAtVisit(home.landlord.userId);
    return this.view(user, id);
  }

  /** The landlord read us the code, so the account is theirs. */
  async bankConfirm(user: Users, id: string, code: string) {
    const { me, home } = await this.mine(user, id);
    const landlord = home.landlord;
    await this.accounts.confirmAtVisit(landlord.userId, code);
    await this.staff.log(me, { did: `Added ${personName(landlord.user)}'s bank account at the visit`, itemType: 'landlord', itemId: landlord.id, item: personName(landlord.user), zoneId: home.zoneId });
    return this.view(user, id);
  }

  /** Filled in. It goes to the landlord now, or as soon as their ID passes. */
  async send(user: Users, id: string) {
    const { me, v, home } = await this.mine(user, id);
    const missing = this.missing(home);
    if (missing.length) throw new BadRequestException(`Add ${missing.join(', ')} first`);
    await this.ds.transaction(async (m) => {
      const done = await m.update(SiteVisit, { id: v.id, status: SiteVisitStatus.STARTED }, { status: SiteVisitStatus.DONE, endedAt: new Date() });
      if (!done.affected) throw new ConflictException('This visit has already changed. Reload the page.');
      await m.update(Property, { id: home.id, status: PropertyStatus.DRAFT }, { filledById: me.userId, filledAt: new Date(), changesAsked: null, changesAskedAt: null });
    });
    await this.staff.log(me, { did: `Listed ${theHome(home)} with its landlord`, itemType: 'visit', itemId: v.id, item: theHome(home), zoneId: v.zoneId });
    await this.forMe.askForYes(home.id);
    return this.view(user, id);
  }

  // ─── Waiting for a yes ───────────────────────────────────

  private async waiting(user: Users, homeId: string): Promise<{ me: StaffMember; home: Property }> {
    const home = await this.listings.find(homeId);
    const me = await this.staff.must(user, 'home_checks', home.zoneId);
    if (!home.filledAt || home.status !== PropertyStatus.DRAFT) throw new ConflictException("This home isn't waiting for a yes any more. Reload the page.");
    return { me, home };
  }

  /** What the lead sees before ringing them. */
  async forYes(user: Users, homeId: string) {
    const { home } = await this.waiting(user, homeId);
    const [by, visit, history, checks] = await Promise.all([
      this.staff.person(home.filledById),
      this.visits().findOne({ where: { propertyId: homeId, status: SiteVisitStatus.DONE, kind: 'listing' }, order: { endedAt: 'DESC' } }),
      this.staff.history('home', homeId),
      this.listings.landlordChecks(home),
    ]);
    return {
      home: { id: home.id, title: home.title, listingType: home.listingType, address: home.address, street: home.street, lga: home.lga, state: home.state, zoneId: home.zoneId },
      landlord: { id: home.landlordId, userId: home.landlord.userId, name: personName(home.landlord.user), phone: home.landlord.user?.phoneNumber ?? null },
      listedBy: personName(by?.user),
      listedAt: visit?.endedAt ?? home.filledAt,
      since: home.forYesSince,
      textedAt: home.yesTextedAt,
      changesAsked: home.changesAsked,
      checks: { phone: checks.phone, identity: checks.identity, bank: !!home.landlord.payoutAccountNumber },
      canText: this.texts.canText,
      history,
    };
  }

  async again(user: Users, homeId: string) {
    const { me, home } = await this.waiting(user, homeId);
    if (!home.forYesSince && !(await this.listings.landlordChecks(home)).identity) throw new ConflictException('Their ID has to pass first');
    if (home.yesTextedAt && Date.now() - home.yesTextedAt.getTime() < 60_000) throw new ConflictException('You just sent it. Give them a minute.');
    await this.forMe.askForYes(home.id, true);
    await this.staff.log(me, { did: `Sent ${theHome(home)} to its landlord again`, itemType: 'home', itemId: home.id, item: theHome(home), zoneId: home.zoneId });
    return this.forYes(user, homeId);
  }

  /** They said yes themselves on a call. */
  async onCall(user: Users, homeId: string) {
    const { me, home } = await this.waiting(user, homeId);
    if (!home.forYesSince) throw new ConflictException('Their ID has to pass first');
    await this.forMe.sayYes(home, 'call');
    await this.staff.log(me, { did: `Marked ${theHome(home)} as a yes on a call`, itemType: 'home', itemId: home.id, item: theHome(home), zoneId: home.zoneId });
    return { ok: true };
  }

  /** Their ID didn't pass at the visit: a link to do it from their own phone. */
  async idLink(user: Users, homeId: string) {
    const home = await this.listings.find(homeId);
    const me = await this.staff.must(user, 'home_checks', home.zoneId);
    const u = home.landlord.user;
    const url = `${siteUrl()}/landlord/profile/edit?section=documents`;
    const text = 'Please send us a photo of your ID, so your home can go live on TuCasa.';
    if (this.texts.canText && u?.phoneNumberVerified && u.phoneNumber) await this.texts.text(u.phoneNumber, `${text} ${url}`);
    else if (u?.email) await this.mail.sendAgentNotice(u.email, 'Send us your ID', [text], { url, label: 'Send my ID' });
    await this.staff.log(me, { did: `Sent ${personName(u)} a link for their ID`, itemType: 'landlord', itemId: home.landlordId, item: personName(u), zoneId: home.zoneId });
    return { byText: this.texts.canText && !!u?.phoneNumberVerified };
  }

  /** "YES" by text. Several homes at once need the website, so we never guess which one they mean. */
  async heard(from: string, body: string): Promise<string | null> {
    if (!/^\s*(yes|yes please|y)\s*[.!]*\s*$/i.test(body)) return 'To talk to us, use the Contact us page on TuCasa. To list your home, reply YES.';
    const landlord = await this.ds.getRepository(Landlord).findOne({ where: { user: { phoneNumber: from, phoneNumberVerified: true } }, relations: ['user'] });
    if (!landlord) return null;
    const homes = await this.forMe.waitingFor(landlord.id);
    if (!homes.length) return "None of your homes is waiting for a yes. Open TuCasa to see them.";
    if (homes.length > 1) return `You have ${homes.length} homes waiting. Say yes to each one on TuCasa: ${siteUrl()}/landlord/listings`;
    try {
      const home = await this.forMe.sayYes(homes[0], 'text');
      if (home.status !== PropertyStatus.PUBLISHED) return `Thank you. You changed ${theHome(home)} after our visit, so TuCasa checks it again before it goes live.`;
      return `Thank you. ${theHome(homes[0]).replace(/^./, (c) => c.toUpperCase())} is live on TuCasa now.`;
    } catch {
      return `We couldn't put it live yet. Open TuCasa to see why: ${siteUrl()}/landlord/listings/${homes[0].id}`;
    }
  }

  /** Homes filled in while the landlord's ID was still being checked. */
  async sendPassed(): Promise<void> {
    const rows = await this.homes().find({ where: { status: PropertyStatus.DRAFT, filledAt: Not(IsNull()), forYesSince: IsNull(), landlordApprovedAt: IsNull(), listForMe: Not(IsNull()), removedAt: IsNull() } });
    for (const p of rows) await this.forMe.askForYes(p.id);
  }
}
