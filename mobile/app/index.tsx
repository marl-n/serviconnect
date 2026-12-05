import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { FontAwesome } from '@expo/vector-icons';
import { authApi, businessApi } from '../src/services/api';
import LoginScreen from '../src/screens/auth/LoginScreen';
import SearchScreen from '../src/screens/customer/SearchScreen';
import ProfileScreen from '../src/screens/customer/ProfileScreen';
import DashboardScreen from '../src/screens/business/DashboardScreen';
import OnboardingScreen from '../src/screens/business/OnboardingScreen';
import LeadSettingsScreen from '../src/screens/business/LeadSettingsScreen';
import MyQuotesScreen from '../src/screens/customer/MyQuotesScreen';
import SavedScreen from '../src/screens/customer/SavedScreen';
import NewServiceRequestScreen from '../src/screens/customer/NewServiceRequestScreen';
import NotificationsScreen, { UnreadBadge, useUnreadCount } from '../src/screens/NotificationsScreen';
import { usePushNotifications, unregisterPush } from '../src/services/push';
import { useHardwareBack } from '../src/hooks/useHardwareBack';

type Tab = 'search' | 'request' | 'profile' | 'quotes' | 'saved' | 'alerts';

interface AppState {
  user: any;
  business: any;
}

export default function Index() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [checking, setChecking] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('search');
  const [needsLeadSetup, setNeedsLeadSetup] = useState(false);
  // Lead to open after a business taps a push, and a counter bumped when a push arrives in the foreground.
  const [pushLeadId, setPushLeadId] = useState<string | null>(null);
  const [pushTick, setPushTick] = useState(0);

  usePushNotifications(!!appState, {
    onReceive: () => setPushTick(t => t + 1),
    onTap: data => {
      setPushTick(t => t + 1);
      if (appState?.user?.role === 'BUSINESS') setPushLeadId(data.leadId ?? null);
      else setActiveTab('quotes');
    },
  });

  useEffect(() => {
    AsyncStorage.getItem('sc_token').then(async token => {
      if (token) {
        try {
          const res = await authApi.getMe();
          const user = res.data;

          let business = null;
          if (user.role === 'BUSINESS') {
            try {
              const bizRes = await businessApi.getMyBusiness();
              business = bizRes.data ?? null;
            } catch {
              business = null;
            }
          }

          setAppState({ user, business });
        } catch {
          await AsyncStorage.removeItem('sc_token');
        }
      }
      setChecking(false);
    });
  }, []);

  const logout = async () => {
    await unregisterPush(); // needs the auth token, so before removing it
    await AsyncStorage.removeItem('sc_token');
    setAppState(null);
    setActiveTab('search');
  };

  if (checking) return (
    <View style={s.centered}>
      <ActivityIndicator size="large" color="#1A56F0" />
    </View>
  );

  if (!appState) return (
    <LoginScreen onLoginSuccess={async (user) => {
      let business = null;
      if (user.role === 'BUSINESS') {
        try {
          const bizRes = await businessApi.getMyBusiness();
          business = bizRes.data ?? null;
        } catch {
          business = null;
        }
      }
      setAppState({ user, business });
    }} />
  );

  const { user, business } = appState;

  // Business user with no profile — show onboarding
  if (user.role === 'BUSINESS' && !business) return (
    <OnboardingScreen onComplete={(biz) => { setAppState({ user, business: biz }); setNeedsLeadSetup(true); }} />
  );

  // Just onboarded — choose service types and towns before the dashboard
  if (user.role === 'BUSINESS' && business && needsLeadSetup) return (
    <LeadSettingsScreen business={business} firstRun onDone={() => setNeedsLeadSetup(false)} />
  );

  // Business user with profile — show dashboard
  if (user.role === 'BUSINESS' && business) return (
    <DashboardScreen
      onViewLead={(id) => {}}
      onLogout={logout}
      openLeadId={pushLeadId}
      onLeadOpened={() => setPushLeadId(null)}
      refreshKey={pushTick}
    />
  );

  return <CustomerTabs user={user} activeTab={activeTab} setActiveTab={setActiveTab} logout={logout} refreshKey={pushTick} />;
}

/** Customer tab layout. Separate so unread-count polling only runs for signed-in customers. */
function CustomerTabs({ user, activeTab, setActiveTab, logout, refreshKey }: {
  user: any; activeTab: Tab; setActiveTab: (t: Tab) => void; logout: () => void; refreshKey: number;
}) {
  const { unread, refresh } = useUnreadCount();
  useEffect(() => { refresh(); }, [activeTab, refreshKey]);
  // Back from any other tab returns to Search; from Search it closes the app.
  useHardwareBack(() => (activeTab !== 'search' ? setActiveTab('search') : false));

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: 'search', label: 'Search', icon: 'search' },
    { key: 'request', label: 'Request', icon: 'plus-circle' },
    { key: 'quotes', label: 'My Quotes', icon: 'file-text-o' },
    { key: 'saved', label: 'Saved', icon: 'heart' },
    { key: 'alerts', label: 'Alerts', icon: 'bell' },
    { key: 'profile', label: 'Account', icon: 'user' },
  ];

  return (
    <View style={s.shell}>
      <View style={s.content}>
        {activeTab === 'search' && <SearchScreen />}
        {activeTab === 'request' && (
          <NewServiceRequestScreen
            onBack={() => setActiveTab('search')}
            onSuccess={() => setActiveTab('quotes')}
          />
        )}
        {activeTab === 'profile' && <ProfileScreen user={user} onLogout={logout} />}
        {activeTab === 'quotes' && <MyQuotesScreen onViewBusiness={(slug) => {}} />}
        {activeTab === 'saved' && <SavedScreen />}
        {activeTab === 'alerts' && <NotificationsScreen onOpen={() => { refresh(); setActiveTab('quotes'); }} />}
      </View>

      <View style={s.tabBar}>
        {tabs.map(tab => (
          <TouchableOpacity
            key={tab.key}
            style={s.tabItem}
            onPress={() => setActiveTab(tab.key)}>
            <View>
              <FontAwesome
                name={tab.icon as any}
                size={20}
                color={activeTab === tab.key ? '#1A56F0' : '#9CA3AF'}
              />
              {tab.key === 'alerts' && <UnreadBadge count={unread} />}
            </View>
            <Text style={[s.tabLabel, activeTab === tab.key && s.tabLabelActive]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  shell: { flex: 1, backgroundColor: '#F4F6FB' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F4F6FB' },
  content: { flex: 1 },
  tabBar: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 0.5, borderTopColor: '#E5E7EB', paddingBottom: 24, paddingTop: 10 },
  tabItem: { flex: 1, alignItems: 'center', gap: 4 },
  tabLabel: { fontSize: 10, color: '#9CA3AF', fontWeight: '500', marginTop: 2 },
  tabLabelActive: { color: '#1A56F0', fontWeight: '700' },
});