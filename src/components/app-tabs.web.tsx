import { useState } from 'react';
import { router, usePathname } from 'expo-router';
import {
  TabList,
  Tabs,
  TabSlot,
  TabTrigger,
} from 'expo-router/ui';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AgentProfilePopover } from '@/components/agent-profile-popover';
import { GloIcon, type GloIconName } from '@/components/glocom-icons';
import { GloColors } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { useChatNotifications } from '@/lib/chat-notifications';

type RailItem = {
  key: string;
  label: string;
  icon: GloIconName;
  href?: '/' | '/chats' | '/contacts' | '/supervisor' | '/dashboard' | '/settings';
  query?: string;
  badge?: number;
  activeMatch: (pathname: string) => boolean;
};

export default function AppTabs() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const desktop = width >= 760;
  const pathname = usePathname();
  const { user, signOut } = useAuth();
  const { unreadCount } = useChatNotifications();
  const [notice, setNotice] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);

  const railItems: RailItem[] = [
    {
      key: 'calls',
      label: 'Calls',
      icon: 'phoneHandset',
      href: '/',
      activeMatch: (p) => p === '/' || p === '/index',
    },
    {
      key: 'chats',
      label: 'Chats',
      icon: 'chat',
      href: '/chats',
      badge: unreadCount,
      activeMatch: (p) => p.startsWith('/chats'),
    },
    {
      key: 'email',
      label: 'Email',
      icon: 'email',
      activeMatch: () => false,
    },
    {
      key: 'dashboard',
      label: 'Dashboard',
      icon: 'dashboard',
      href: '/dashboard',
      activeMatch: (p) => p.startsWith('/dashboard'),
    },
    {
      key: 'conversations',
      label: 'Conversations',
      icon: 'conversations',
      href: '/chats',
      activeMatch: () => false,
    },
    {
      key: 'contacts',
      label: 'Contacts',
      icon: 'contacts',
      href: '/contacts',
      activeMatch: (p) => p.startsWith('/contacts'),
    },
    ...(user?.role === 'supervisor'
      ? [
          {
            key: 'supervisor',
            label: 'Supervisor',
            icon: 'shield' as GloIconName,
            href: '/supervisor' as const,
            activeMatch: (p: string) => p.startsWith('/supervisor'),
          },
        ]
      : []),
  ];

  function handleNotice(text: string) {
    setNotice(text);
    setTimeout(() => {
      setNotice((current) => (current === text ? '' : current));
    }, 2800);
  }

  function handlePress(item: RailItem) {
    if (item.key === 'email') {
      handleNotice('Email integration is coming soon.');
      return;
    }
    if (item.href) {
      router.push(item.href);
    }
  }

  const initials = (user?.displayName || 'A')
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <Tabs>
      <TabSlot
        style={
          desktop
            ? styles.desktopSlot
            : [styles.mobileSlot, { paddingBottom: 62 + insets.bottom }]
        }
      />

      {/* Hidden triggers so expo-router/ui keeps all routes registered */}
      <TabList style={styles.hiddenTabList}>
        <TabTrigger name="index" href="/" />
        <TabTrigger name="chats" href="/chats" />
        <TabTrigger name="contacts" href="/contacts" />
        <TabTrigger name="dashboard" href="/dashboard" />
        <TabTrigger name="supervisor" href="/supervisor" />
        <TabTrigger name="settings" href="/settings" />
      </TabList>

      {desktop ? (
        <View style={styles.sidebarRail}>
          <View style={styles.railTop}>
            {railItems.map((item) => {
              const active = item.activeMatch(pathname);
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  onPress={() => handlePress(item)}
                  style={({ hovered }: { hovered?: boolean }) => [
                    styles.railItem,
                    active && styles.railItemActive,
                    hovered && !active && styles.railItemHover,
                  ]}>
                  {active && <View style={styles.railActiveStripe} />}
                  <View style={styles.railIconWrap}>
                    <GloIcon
                      name={item.icon}
                      size={22}
                      color={active ? '#FFFFFF' : 'rgba(255,255,255,0.9)'}
                      filled={item.icon === 'phoneHandset' && active}
                    />
                    {Boolean(item.badge && item.badge > 0) && (
                      <View style={styles.railBadge}>
                        <Text style={styles.railBadgeText}>
                          {item.badge! > 99 ? '99+' : item.badge}
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[styles.railLabel, active && styles.railLabelActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.railBottom}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Settings"
              onPress={() => router.push('/settings')}
              style={({ hovered }: { hovered?: boolean }) => [
                styles.railUtilityBtn,
                pathname.startsWith('/settings') && styles.railItemActive,
                hovered && !pathname.startsWith('/settings') && styles.railItemHover,
              ]}>
              <GloIcon name="settings" size={20} color="#FFFFFF" />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sign out"
              onPress={() => {
                void signOut();
              }}
              style={({ hovered }: { hovered?: boolean }) => [
                styles.railUtilityBtn,
                hovered && styles.railItemHover,
              ]}>
              <GloIcon name="signOut" size={20} color="#FFFFFF" />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open agent profile"
              onPress={() => setProfileOpen((v) => !v)}
              style={styles.railAvatarWrap}>
              <View style={styles.railAvatar}>
                <Text style={styles.railAvatarText}>{initials}</Text>
              </View>
              <View style={styles.railPresenceDot} />
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={[styles.mobileBar, { paddingBottom: Math.max(insets.bottom, 6) }]}>
          {[
            railItems[0],
            railItems[1],
            railItems[5],
            railItems[3],
            ...(user?.role === 'supervisor' ? [railItems[6]] : []),
          ].map((item) => {
            const active = item.activeMatch(pathname);
            return (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={() => handlePress(item)}
                style={[styles.mobileItem, active && styles.mobileItemActive]}>
                <View style={styles.railIconWrap}>
                  <GloIcon name={item.icon} size={18} color="#FFFFFF" />
                  {Boolean(item.badge && item.badge > 0) && (
                    <View style={styles.railBadge}>
                      <Text style={styles.railBadgeText}>
                        {item.badge! > 99 ? '99+' : item.badge}
                      </Text>
                    </View>
                  )}
                </View>
                <Text numberOfLines={1} style={[styles.mobileLabel, active && styles.railLabelActive]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => router.push('/settings')}
            style={[styles.mobileItem, pathname.startsWith('/settings') && styles.mobileItemActive]}>
            <GloIcon name="settings" size={18} color="#FFFFFF" />
            <Text numberOfLines={1} style={[styles.mobileLabel, pathname.startsWith('/settings') && styles.railLabelActive]}>
              Settings
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open agent profile"
            onPress={() => setProfileOpen((v) => !v)}
            style={styles.mobileItem}>
            <View style={[styles.railAvatar, { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5 }]}>
              <Text style={[styles.railAvatarText, { fontSize: 9 }]}>{initials}</Text>
            </View>
            <Text numberOfLines={1} style={styles.mobileLabel}>Profile</Text>
          </Pressable>
        </View>
      )}

      {!!notice && (
        <View style={[styles.noticeToast, desktop ? styles.noticeToastDesktop : styles.noticeToastMobile]}>
          <Text style={styles.noticeToastText}>{notice}</Text>
        </View>
      )}

      <AgentProfilePopover visible={profileOpen} onClose={() => setProfileOpen(false)} />
    </Tabs>
  );
}

const RAIL_WIDTH = 74;

const styles = StyleSheet.create({
  hiddenTabList: {
    display: 'none',
  },
  mobileSlot: {
    flex: 1,
    backgroundColor: GloColors.white,
  },
  desktopSlot: {
    height: '100%',
    marginLeft: RAIL_WIDTH,
    backgroundColor: GloColors.white,
  },
  sidebarRail: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: RAIL_WIDTH,
    backgroundColor: GloColors.blue,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    paddingBottom: 14,
    zIndex: 20,
  },
  railTop: {
    width: '100%',
    gap: 2,
  },
  railItem: {
    width: '100%',
    paddingVertical: 11,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    position: 'relative',
  },
  railItemActive: {
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  railItemHover: {
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  railActiveStripe: {
    position: 'absolute',
    left: 0,
    top: 8,
    bottom: 8,
    width: 3,
    backgroundColor: '#FFFFFF',
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  railIconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  railLabel: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 9.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  railLabelActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  railBadge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: '#E53935',
    borderWidth: 1.5,
    borderColor: GloColors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  railBottom: {
    width: '100%',
    alignItems: 'center',
    gap: 6,
  },
  railUtilityBtn: {
    width: 44,
    height: 36,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railAvatarWrap: {
    marginTop: 4,
    position: 'relative',
  },
  railAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#E1EEF7',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  railAvatarText: {
    color: GloColors.blueDark,
    fontSize: 12,
    fontWeight: '800',
  },
  railPresenceDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: GloColors.online,
    borderWidth: 2,
    borderColor: GloColors.blue,
  },
  mobileBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: GloColors.blue,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 7,
    borderTopWidth: 1,
    borderTopColor: GloColors.blueDark,
    zIndex: 20,
  },
  mobileItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    gap: 3,
    borderRadius: 6,
    marginHorizontal: 2,
  },
  mobileItemActive: {
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  mobileLabel: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 10,
    fontWeight: '600',
  },
  noticeToast: {
    position: 'absolute',
    bottom: 18,
    backgroundColor: '#2B343B',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 6,
    zIndex: 50,
  },
  noticeToastDesktop: {
    left: RAIL_WIDTH + 16,
  },
  noticeToastMobile: {
    left: 16,
    right: 16,
    bottom: 74,
    alignItems: 'center',
  },
  noticeToastText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '500',
  },
});
