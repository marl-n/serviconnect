import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { isRunningInExpoGo } from 'expo';
import * as Notifications from 'expo-notifications';
import { notificationsApi } from './api';

/** What the backend puts in every push: the notification type plus its ids (see PushService). */
export interface PushData {
  type?: 'NEW_LEAD' | 'LEAD_UNLOCKED' | 'NEW_QUOTE' | 'QUOTE_ACCEPTED' | 'QUOTE_DECLINED';
  leadId?: string;
  serviceRequestId?: string;
  quoteId?: string;
}

/** Must match ANDROID_CHANNEL_ID in backend/src/notifications/push.service.ts. */
const ANDROID_CHANNEL_ID = 'default';

// Show pushes as banners even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let registeredToken: string | null = null;

/**
 * Asks for permission, gets this device's Expo push token and sends it to the
 * backend. Never throws: without push the app still works through polling.
 * Expo Go on Android cannot receive remote push (removed in SDK 53), so it is
 * skipped there; use a development or preview build to test push.
 */
export async function registerForPush(): Promise<void> {
  try {
    if (Platform.OS === 'web') return;
    if (Platform.OS === 'android' && isRunningInExpoGo()) {
      console.log('[push] skipped: Expo Go on Android has no remote push. Use a development build.');
      return;
    }
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
        name: 'Leads and quotes',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#1A56F0',
      });
    }

    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await notificationsApi.registerPushToken(token, Platform.OS);
    registeredToken = token;
  } catch (err) {
    console.warn('[push] registration failed:', (err as Error).message);
  }
}

/** Stops push to this device. Call before clearing the auth token, since the request needs it. */
export async function unregisterPush(): Promise<void> {
  const token = registeredToken;
  registeredToken = null;
  if (!token) return;
  try {
    await notificationsApi.removePushToken(token);
  } catch {
    // The backend also drops tokens Expo reports as unregistered.
  }
}

/**
 * While signed in: registers the device, calls onReceive when a push arrives
 * with the app open, and onTap when the user opens the app from a push
 * (including a tap that launched the app).
 */
export function usePushNotifications(
  signedIn: boolean,
  handlers: { onReceive: (data: PushData) => void; onTap: (data: PushData) => void },
) {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!signedIn || Platform.OS === 'web') return;
    registerForPush();

    const dataOf = (n: Notifications.Notification) => (n.request.content.data ?? {}) as PushData;
    const received = Notifications.addNotificationReceivedListener(n => ref.current.onReceive(dataOf(n)));
    const tapped = Notifications.addNotificationResponseReceivedListener(r => {
      ref.current.onTap(dataOf(r.notification));
      Notifications.clearLastNotificationResponseAsync().catch(() => {});
    });

    Notifications.getLastNotificationResponseAsync()
      .then(r => {
        if (!r) return;
        ref.current.onTap(dataOf(r.notification));
        return Notifications.clearLastNotificationResponseAsync();
      })
      .catch(() => {});

    return () => {
      received.remove();
      tapped.remove();
    };
  }, [signedIn]);
}
