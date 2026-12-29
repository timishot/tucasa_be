import { Role } from '@/common/enums/role.enum';
import { UsersService } from './user.service';

const saved = { id: '1', email: 'ada@example.test', firstName: 'Ada' };
const setUp = (locked = false) => {
  const repo = { findOne: jest.fn(async ({ where }: any) => (where.email ? { id: '2' } : { ...saved })), save: jest.fn(async (u: any) => u) };
  return { repo, users: new UsersService(repo as never, { nameIsLocked: async () => locked } as never) };
};

describe('changing my own details', () => {
  it("doesn't say whether an email is taken", async () => {
    const { users } = setUp();
    await expect(users.update('1', { email: 'bola@example.test', firstName: 'Ada' } as never)).resolves.toMatchObject({ email: saved.email });
  });

  it('still tells staff when an email is taken', async () => {
    const { users } = setUp();
    await expect(users.update('1', { email: 'bola@example.test' } as never, { role: Role.ADMIN } as never)).rejects.toMatchObject({ status: 409 });
  });

  it('keeps a name TuCasa has an ID for', async () => {
    await expect(setUp(true).users.update('1', { firstName: 'Someone' } as never)).rejects.toMatchObject({ status: 409 });
  });
});
