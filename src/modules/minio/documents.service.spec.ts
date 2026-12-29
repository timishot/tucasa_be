import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DocumentsService, MOST_AN_HOUR } from './documents.service';

const ANA = randomUUID();
const BEN = randomUUID();
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const pdf = Buffer.from('%PDF-1.7');
const webp = Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1');
const upload = (buffer: Buffer) => ({ buffer, originalname: 'x', mimetype: 'image/jpeg' }) as never;

function setUp() {
  const files = new Map<string, string>();
  const store = {
    isOurs: (url: string) => url.startsWith('https://files.test/homes/'),
    putPrivate: async (key: string, _: Buffer, type: string) => void files.set(key, type),
    privateFile: async (key: string) => (files.has(key) ? { type: files.get(key)!, bytes: 6 } : null),
    privateLink: async (key: string) => `https://signed.test/${key}`,
    privateKeys: async (start: string) => [...files.keys()].filter((k) => k.startsWith(start)),
    removePrivate: async (keys: string[]) => keys.forEach((k) => files.delete(k)),
  };
  return { files, documents: new DocumentsService(store as never) };
}

describe('Private documents', () => {
  it.each([[jpg, 'image/jpeg'], [pdf, 'application/pdf'], [webp, 'image/webp']])('keeps a photo or PDF by what it really is', async (buffer, type) => {
    const { documents } = setUp();
    const { url } = await documents.keep(ANA, upload(buffer));
    expect(url).toMatch(new RegExp(`^private:documents/${ANA}/`));
    expect(await documents.theirs(url, ANA)).toEqual({ type, bytes: 6 });
  });

  it('refuses anything else, whatever it is called', async () => {
    const { documents, files } = setUp();
    await expect(documents.keep(ANA, upload(Buffer.from('<html>')))).rejects.toBeInstanceOf(BadRequestException);
    await expect(documents.keep(ANA)).rejects.toBeInstanceOf(BadRequestException);
    expect(files.size).toBe(0);
  });

  it('only takes what the same person uploaded', async () => {
    const { documents, files } = setUp();
    const { url } = await documents.keep(ANA, upload(jpg));
    files.set(`identity/${ANA}/${randomUUID()}.jpg`, 'image/jpeg');
    expect(await documents.theirs(url, BEN)).toBeNull();
    const file = url.split('/').pop();
    for (const other of ['https://files.test/homes/a', `private:documents/${BEN}/../${ANA}/${file}`, url.replace('documents/', 'identity/'), url.slice('private:'.length), 'private:'])
      expect([other, await documents.theirs(other, BEN)]).toEqual([other, null]);
    expect(await documents.theirs(`private:documents/${ANA}/${randomUUID()}.jpg`, ANA)).toBeNull();
  });

  it('opens one with a signed link', async () => {
    const { documents } = setUp();
    const { url } = await documents.keep(ANA, upload(jpg));
    expect(await documents.open(url)).toMatch(/^https:\/\/signed\.test\/documents\//);
    for (const bad of [null, undefined, '', 'javascript:alert(1)']) await expect(documents.open(bad)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('stops one person filling the store', async () => {
    const { documents } = setUp();
    for (let i = 0; i < MOST_AN_HOUR; i++) await documents.keep(ANA, upload(jpg));
    await expect(documents.keep(ANA, upload(jpg))).rejects.toMatchObject({ status: 429 });
    await expect(documents.keep(BEN, upload(jpg))).resolves.toBeDefined();
  });

  it("deletes a person's files, apart from the ones to keep", async () => {
    const { documents, files } = setUp();
    const [stay] = [await documents.keep(ANA, upload(jpg)), await documents.keep(ANA, upload(pdf)), await documents.keep(BEN, upload(jpg))];
    await documents.forget(ANA, [stay.url]);
    expect(files.size).toBe(2);
    expect(await documents.theirs(stay.url, ANA)).not.toBeNull();
  });
});
