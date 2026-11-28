import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import type { NotificationInput } from './notifications.service';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo accepts at most 100 messages per request. */
const CHUNK_SIZE = 100;
/** The Android channel the mobile app creates at high importance, so pushes show as heads-up banners. */
export const ANDROID_CHANNEL_ID = 'default';
export const EXPO_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[^\]]+\]$/;

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  sound: 'default';
  priority: 'high';
  channelId: string;
}

export interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

/**
 * Phone push through Expo's push service (which relays to FCM and APNs).
 * Like the in-app notifications it backs, sending never throws.
 */
@Injectable()
export class PushService {
  private readonly log = new Logger(PushService.name);
  constructor(private prisma: PrismaService) {}

  /** Stores a device token for this user. A token already held by another user moves to this one. */
  async register(userId: string, token: string, platform?: string) {
    await this.prisma.pushToken.upsert({
      where: { token },
      create: { token, userId, platform },
      update: { userId, platform },
    });
    return { ok: true };
  }

  /** Removes a device token, only if it belongs to this user (called on logout). */
  async unregister(userId: string, token: string) {
    await this.prisma.pushToken.deleteMany({ where: { token, userId } });
    return { ok: true };
  }

  async sendToUsers(items: NotificationInput[]) {
    try {
      if (items.length === 0) return;
      const tokens = await this.prisma.pushToken.findMany({
        where: { userId: { in: [...new Set(items.map(i => i.userId))] } },
        select: { token: true, userId: true },
      });
      if (tokens.length === 0) return;

      const byUser = new Map<string, string[]>();
      for (const t of tokens) byUser.set(t.userId, [...(byUser.get(t.userId) ?? []), t.token]);

      const messages: ExpoMessage[] = items.flatMap(n =>
        (byUser.get(n.userId) ?? []).map(to => ({
          to,
          title: n.title,
          body: n.body,
          data: { type: n.type, ...(n.data ?? {}) },
          sound: 'default' as const,
          priority: 'high' as const,
          channelId: ANDROID_CHANNEL_ID,
        })),
      );

      const dead = new Set<string>();
      for (let i = 0; i < messages.length; i += CHUNK_SIZE) {
        const chunk = messages.slice(i, i + CHUNK_SIZE);
        try {
          const tickets = await this.post(chunk);
          tickets.forEach((t, j) => {
            if (t?.status !== 'error') return;
            if (t.details?.error === 'DeviceNotRegistered') dead.add(chunk[j].to);
            else this.log.warn(`Push to ${chunk[j].to} failed: ${t.details?.error ?? t.message}`);
          });
        } catch (err) {
          this.log.error(`Could not send ${chunk.length} push message(s): ${(err as Error).message}`);
        }
      }

      if (dead.size > 0) await this.prisma.pushToken.deleteMany({ where: { token: { in: [...dead] } } });
    } catch (err) {
      this.log.error(`Push delivery failed: ${(err as Error).message}`);
    }
  }

  /** One request to Expo. Returns one ticket per message, in order. */
  protected async post(messages: ExpoMessage[]): Promise<ExpoTicket[]> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (process.env.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
    const res = await fetch(EXPO_PUSH_URL, { method: 'POST', headers, body: JSON.stringify(messages) });
    const json: any = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Expo push HTTP ${res.status}: ${json?.errors?.[0]?.message ?? 'no body'}`);
    return Array.isArray(json?.data) ? json.data : [];
  }
}
