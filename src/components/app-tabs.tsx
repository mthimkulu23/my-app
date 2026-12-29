import { NativeTabs } from 'expo-router/native-tabs';

import { GloColors } from '@/constants/theme';
import { useChatNotifications } from '@/lib/chat-notifications';

export default function AppTabs() {
  const { unreadCount } = useChatNotifications();

  return (
    <NativeTabs
      backgroundColor={GloColors.blue}
      indicatorColor="rgba(255,255,255,0.2)"
      labelStyle={{
        default: { color: 'rgba(255,255,255,0.8)' },
        selected: { color: '#FFFFFF' },
      }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Calls</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require('@/assets/images/tabIcons/home.png')}
          renderingMode="template"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="chats">
        <NativeTabs.Trigger.Label>
          {unreadCount > 0 ? `Chats (${unreadCount})` : 'Chats'}
        </NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require('@/assets/images/tabIcons/explore.png')}
          renderingMode="template"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="contacts">
        <NativeTabs.Trigger.Label>Contacts</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require('@/assets/images/tabIcons/home.png')}
          renderingMode="template"
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
