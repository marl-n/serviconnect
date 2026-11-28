import { PushService, ExpoMessage, ExpoTicket } from './push.service';

/** Minimal in-memory stand-in for prisma.pushToken. */
function fakePrisma(initial: { token: string; userId: string }[] = []) {
  let rows = initial.map(r => ({ ...r, platform: null as string | null }));
  return {
    get rows() { return rows; },
    pushToken: {
      upsert: jest.fn(async ({ where, create, update }) => {
        const row = rows.find(r => r.token === where.token);
        if (row) Object.assign(row, update); else rows.push({ platform: null, ...create });
      }),
      deleteMany: jest.fn(async ({ where }) => {
        const tokens: string[] = where.token?.in ?? [where.token];
        rows = rows.filter(r => !(tokens.includes(r.token) && (!where.userId || r.userId === where.userId)));
      }),
      findMany: jest.fn(async ({ where }) => rows.filter(r => where.userId.in.includes(r.userId))),
    },
  };
}

class TestPushService extends PushService {
  sent: ExpoMessage[][] = [];
  reply: (msgs: ExpoMessage[]) => ExpoTicket[] = msgs => msgs.map(() => ({ status: 'ok' }));
  protected async post(messages: ExpoMessage[]) {
    this.sent.push(messages);
    return this.reply(messages);
  }
}

const note = (userId: string, extra: Partial<{ title: string }> = {}) => ({
  userId, type: 'NEW_LEAD' as const, title: extra.title ?? 'New lead', body: 'Plumbing in Sandton', data: { leadId: 'L1' },
});

describe('PushService', () => {
  it('sends one message per device of each recipient, with the type and data for tap routing', async () => {
    const prisma = fakePrisma([
      { token: 'ExponentPushToken[a]', userId: 'u1' },
      { token: 'ExponentPushToken[b]', userId: 'u1' },
      { token: 'ExponentPushToken[c]', userId: 'u2' },
    ]);
    const push = new TestPushService(prisma as any);
    await push.sendToUsers([note('u1'), note('u3')]);

    expect(push.sent).toHaveLength(1);
    expect(push.sent[0].map(m => m.to)).toEqual(['ExponentPushToken[a]', 'ExponentPushToken[b]']);
    expect(push.sent[0][0]).toMatchObject({
      title: 'New lead', body: 'Plumbing in Sandton', priority: 'high', channelId: 'default',
      data: { type: 'NEW_LEAD', leadId: 'L1' },
    });
  });

  it('makes no request when no recipient has a device', async () => {
    const push = new TestPushService(fakePrisma() as any);
    await push.sendToUsers([note('u1')]);
    expect(push.sent).toHaveLength(0);
  });

  it('splits more than 100 messages into several requests', async () => {
    const devices = Array.from({ length: 150 }, (_, i) => ({ token: `ExponentPushToken[${i}]`, userId: `u${i}` }));
    const push = new TestPushService(fakePrisma(devices) as any);
    await push.sendToUsers(devices.map(d => note(d.userId)));
    expect(push.sent.map(c => c.length)).toEqual([100, 50]);
  });

  it('deletes tokens Expo reports as DeviceNotRegistered and keeps the rest', async () => {
    const prisma = fakePrisma([
      { token: 'ExponentPushToken[old]', userId: 'u1' },
      { token: 'ExponentPushToken[new]', userId: 'u1' },
    ]);
    const push = new TestPushService(prisma as any);
    push.reply = msgs => msgs.map(m => (m.to.includes('old')
      ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }
      : { status: 'ok' }));
    await push.sendToUsers([note('u1')]);
    expect(prisma.rows.map(r => r.token)).toEqual(['ExponentPushToken[new]']);
  });

  it('never throws when Expo is unreachable', async () => {
    const push = new TestPushService(fakePrisma([{ token: 'ExponentPushToken[a]', userId: 'u1' }]) as any);
    push.reply = () => { throw new Error('network down'); };
    await expect(push.sendToUsers([note('u1')])).resolves.toBeUndefined();
  });

  it('moves a token to whoever signed in last, and only removes a token for its owner', async () => {
    const prisma = fakePrisma([{ token: 'ExponentPushToken[a]', userId: 'u1' }]);
    const push = new TestPushService(prisma as any);
    await push.register('u2', 'ExponentPushToken[a]', 'android');
    expect(prisma.rows).toEqual([{ token: 'ExponentPushToken[a]', userId: 'u2', platform: 'android' }]);

    await push.unregister('u1', 'ExponentPushToken[a]');
    expect(prisma.rows).toHaveLength(1);
    await push.unregister('u2', 'ExponentPushToken[a]');
    expect(prisma.rows).toHaveLength(0);
  });
});
