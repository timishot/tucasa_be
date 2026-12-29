jest.mock('@thallesp/nestjs-better-auth', () => ({ AllowAnonymous: () => () => undefined }));

import { ForbiddenException } from '@nestjs/common';
import { getExpectedTwilioSignature } from 'twilio/lib/webhooks/webhooks';
import type { ListForMeService } from '@/modules/properties/list-for-me.service';
import { ListingVisitService } from './listing-visit.service';
import { TextsController } from './texts.controller';

const URL = 'https://api.example.com/texts/incoming';
const home = (id: string) => ({ id, title: `Flat ${id}` });

function setUp(waiting: unknown[], landlord: unknown = { id: 'l1' }) {
  const findOne = jest.fn().mockResolvedValue(landlord);
  const forMe = { waitingFor: jest.fn().mockResolvedValue(waiting), sayYes: jest.fn(async (h: object) => ({ ...h, status: 'published' })) };
  const ds = { getRepository: () => ({ findOne }) };
  const no = {} as never;
  const service = new ListingVisitService(ds as never, no, no, forMe as unknown as ListForMeService, no, no, no, no, no, no);
  const send = (Body: string, signature?: string) => {
    const body = { From: '+2348000000001', Body };
    return new TextsController(service).incoming({ headers: { 'x-twilio-signature': signature ?? getExpectedTwilioSignature('secret', URL, body) } } as never, body);
  };
  return { forMe, findOne, send };
}

describe('texts people send back', () => {
  const before = { ...process.env };
  beforeEach(() => Object.assign(process.env, { TWILIO_AUTH_TOKEN: 'secret', TWILIO_TEXTS_URL: URL }));
  afterAll(() => { process.env = before; });

  it('refuses a text Twilio did not sign', async () => {
    const t = setUp([home('a')]);
    await expect(t.send('YES', 'made-up')).rejects.toBeInstanceOf(ForbiddenException);
    expect(t.forMe.sayYes).not.toHaveBeenCalled();
  });

  it('refuses everything until the address is set', async () => {
    delete process.env.TWILIO_TEXTS_URL;
    await expect(setUp([home('a')]).send('YES')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each(['YES', 'yes.', ' Yes please '])('takes "%s" as a yes when one home is waiting', async (word) => {
    const t = setUp([home('a')]);
    expect(await t.send(word)).toContain('is live on TuCasa now');
    expect(t.forMe.sayYes).toHaveBeenCalledWith(home('a'), 'text');
  });

  it('says so when the home goes to staff first', async () => {
    const t = setUp([home('a')]);
    t.forMe.sayYes.mockImplementation(async (h) => ({ ...h, status: 'pending' }));
    expect(await t.send('YES')).toContain('TuCasa checks it again before it goes live');
  });

  it.each(['yesterday', 'no', 'yes but change the rent'])('does not take "%s" as a yes', async (word) => {
    const t = setUp([home('a')]);
    await t.send(word);
    expect(t.forMe.sayYes).not.toHaveBeenCalled();
  });

  it('never guesses between two homes', async () => {
    const t = setUp([home('a'), home('b')]);
    expect(await t.send('YES')).toContain('You have 2 homes waiting');
    expect(t.forMe.sayYes).not.toHaveBeenCalled();
  });

  it('only listens to a checked number, and says nothing to strangers', async () => {
    const t = setUp([home('a')], null);
    expect(await t.send('YES')).not.toContain('<Message>');
    expect(t.findOne.mock.calls[0][0].where).toEqual({ user: { phoneNumber: '+2348000000001', phoneNumberVerified: true } });
  });
});
