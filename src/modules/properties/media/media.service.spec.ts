import { MediaService } from './media.service';

const add = (url: string) => {
  const repo = { findOne: async () => ({}), save: async (m: unknown) => m };
  return new MediaService(repo as never, repo as never).addVideoUrl('p1', url);
};

describe('video links', () => {
  it('answers at once, whatever is typed', async () => {
    const started = Date.now();
    await add(`https://a.co/${'a'.repeat(26)}!`).catch(() => undefined);
    expect(Date.now() - started).toBeLessThan(200);
  });

  it('takes a web address and nothing else', async () => {
    await expect(add('https://files.example.test/homes/7d2c-1')).resolves.toMatchObject({ videoUrl: 'https://files.example.test/homes/7d2c-1' });
    for (const bad of ['javascript:alert(1)', 'ftp://a.co/x', 'https://', 'a video']) await expect(add(bad)).rejects.toThrow('Invalid video URL');
  });
});
