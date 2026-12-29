import { ChatGateway } from './chat-gateway';

const client = (id: string, sessionId?: string) => ({ id, data: { sessionId }, disconnect: jest.fn() });

function make(query: jest.Mock, clients: any[]) {
  const g = new ChatGateway({} as any, {} as any, {} as any, {} as any, { query } as any);
  g.server = { sockets: new Map(clients.map((c) => [c.id, c])) } as any;
  return g;
}

describe('Chat connections of people who are no longer logged in', () => {
  it('are closed, and the others stay', async () => {
    const [here, gone, joining] = [client('1', 's-1'), client('2', 's-2'), client('3')];
    await make(jest.fn(async () => [{ id: 's-1' }]), [here, gone, joining]).dropLoggedOut();
    expect(gone.disconnect).toHaveBeenCalledWith(true);
    expect(here.disconnect).not.toHaveBeenCalled();
    expect(joining.disconnect).not.toHaveBeenCalled();
  });

  it('all stay when the check itself fails', async () => {
    const here = client('1', 's-1');
    await make(jest.fn().mockRejectedValue(new Error('busy')), [here]).dropLoggedOut();
    expect(here.disconnect).not.toHaveBeenCalled();
  });
});
