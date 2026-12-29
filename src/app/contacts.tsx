import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GloIcon, type GloIconName } from '@/components/glocom-icons';
import { ConferenceModal, MeetingModal, VoicemailModal } from '@/components/glocom-dialogs';
import { GloColors } from '@/constants/theme';
import { useOnlineAgents } from '@/hooks/use-online-agents';
import { useQueues } from '@/hooks/use-queues';
import { apiRequest, type ConversationSummary } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useChatNotifications } from '@/lib/chat-notifications';

type ToolbarAction = {
  key: string;
  label: string;
  icon: GloIconName;
  dot?: boolean;
  onPress: () => void;
};

type ContactItem = {
  id: string;
  name: string;
  initials: string;
  online: boolean;
  queues: string[];
  extension: string;
  kind: 'agent' | 'whatsapp';
  conversationId?: string;
  accentColor: string;
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function ContactsScreen() {
  const { user, token, signOut } = useAuth();
  const { agents, loading: agentsLoading } = useOnlineAgents();
  const { queues } = useQueues();
  const {
    conversations,
    unreadCount,
    setSelectedConversationId,
    refreshConversations,
  } = useChatNotifications();

  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('All Queues');
  const [departmentOpen, setDepartmentOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState('');
  const [conferenceOpen, setConferenceOpen] = useState(false);
  const [meetingOpen, setMeetingOpen] = useState(false);
  const [voicemailOpen, setVoicemailOpen] = useState(false);

  const showToast = (msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => {
      setStatusBanner((cur) => (cur === msg ? '' : cur));
    }, 2600);
  };

  const filterOptions = useMemo(() => {
    const hasWhatsApp = conversations.some((c) => c.channel === 'whatsapp');
    return [
      'All Queues',
      ...queues.map((q) => q.name),
      ...(hasWhatsApp ? ['WhatsApp'] : []),
    ];
  }, [queues, conversations]);

  const contacts = useMemo<ContactItem[]>(() => {
    const agentItems: ContactItem[] = agents.map((agent) => ({
      id: `agent-${agent.id}`,
      name: agent.displayName,
      initials: getInitials(agent.displayName),
      online: agent.online,
      queues: queues.filter((q) => q.agentIds.includes(agent.id)).map((q) => q.name),
      extension: agent.agentId || '—',
      kind: 'agent',
      accentColor: agent.online ? GloColors.amber : GloColors.border,
    }));

    const waItems: ContactItem[] = conversations
      .filter((c) => c.channel === 'whatsapp')
      .map((conv, idx) => {
        const name = conv.contactName || conv.contactAddress || 'WhatsApp Customer';
        return {
          id: `wa-${conv.id}`,
          name,
          initials: getInitials(name),
          online: Boolean(conv.unread),
          queues: ['WhatsApp'],
          extension: conv.contactAddress || `WA-${idx + 1}`,
          kind: 'whatsapp',
          conversationId: conv.id,
          accentColor: conv.unread ? GloColors.online : GloColors.amber,
        };
      });

    return [...agentItems, ...waItems];
  }, [agents, conversations, queues]);

  const filteredContacts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return contacts.filter((c) => {
      const matchesDept = department === 'All Queues' || c.queues.includes(department);
      const matchesTerm = !term || c.name.toLowerCase().includes(term) || c.extension.toLowerCase().includes(term);
      return matchesDept && matchesTerm;
    });
  }, [contacts, department, search]);

  async function openContactChat(contact: ContactItem) {
    if (contact.kind === 'whatsapp' && contact.conversationId) {
      setSelectedConversationId(contact.conversationId);
      router.push('/chats');
      return;
    }
    const agentId = contact.id.replace('agent-', '');
    if (!token) return;
    try {
      const conversation = await apiRequest<ConversationSummary>(
        '/api/conversations',
        {
          method: 'POST',
          body: JSON.stringify({ userId: agentId }),
        },
        token
      );
      setSelectedConversationId(conversation.id);
      void refreshConversations();
      router.push('/chats');
    } catch {
      router.push('/chats');
    }
  }

  function callContact(contact: ContactItem) {
    router.push(`/?tab=Phone&dial=${encodeURIComponent(contact.extension)}`);
  }

  const toolbarActions: ToolbarAction[] = [
    { key: 'phone', label: 'Phone', icon: 'phone', onPress: () => router.push('/?tab=Phone') },
    { key: 'conference', label: 'Conference', icon: 'conference', onPress: () => setConferenceOpen(true) },
    { key: 'meeting', label: 'Meeting', icon: 'meeting', dot: true, onPress: () => setMeetingOpen(true) },
    { key: 'chat', label: 'Chat', icon: 'chat', onPress: () => router.push('/chats') },
    { key: 'voicemail', label: 'Voicemail', icon: 'voicemail', onPress: () => setVoicemailOpen(true) },
    { key: 'agentPanel', label: 'Agent Panel', icon: 'agentPanel', onPress: () => router.push('/') },
  ];

  const firstName = user?.displayName?.split(/\s+/)[0] || user?.displayName || 'Agent';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.page}>
        {/* ── Top Menu Bar (File | Tools | Help) ── */}
        <View style={styles.menuBar}>
          {(['File', 'Tools', 'Help'] as const).map((label) => (
            <Pressable
              key={label}
              onPress={() => setActiveMenu((cur) => (cur === label ? null : label))}
              style={[styles.menuItem, activeMenu === label && styles.menuItemActive]}>
              <Text style={styles.menuItemText}>{label}</Text>
            </Pressable>
          ))}
          {activeMenu && (
            <View style={[styles.menuDropdown, activeMenu === 'Tools' && { left: 46 }, activeMenu === 'Help' && { left: 96 }]}>
              {activeMenu === 'File' && (
                <>
                  <Pressable style={styles.menuOption} onPress={() => { setActiveMenu(null); router.push('/?tab=Phone'); }}>
                    <Text style={styles.menuOptionText}>New Call</Text>
                  </Pressable>
                  <Pressable style={styles.menuOption} onPress={() => { setActiveMenu(null); router.push('/chats'); }}>
                    <Text style={styles.menuOptionText}>New Chat</Text>
                  </Pressable>
                  <Pressable style={styles.menuOption} onPress={() => { setActiveMenu(null); void signOut(); }}>
                    <Text style={styles.menuOptionText}>Sign out</Text>
                  </Pressable>
                </>
              )}
              {activeMenu === 'Tools' && (
                <>
                  <Pressable style={styles.menuOption} onPress={() => { setActiveMenu(null); router.push('/'); }}>
                    <Text style={styles.menuOptionText}>Agent Panel</Text>
                  </Pressable>
                  <Pressable style={styles.menuOption} onPress={() => { setActiveMenu(null); router.push('/?tab=CRM'); }}>
                    <Text style={styles.menuOptionText}>Analytics Dashboard</Text>
                  </Pressable>
                </>
              )}
              {activeMenu === 'Help' && (
                <Pressable style={styles.menuOption} onPress={() => { setActiveMenu(null); showToast('Relay Agent Edition · Live Workspace'); }}>
                  <Text style={styles.menuOptionText}>About Relay</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>

        {/* ── Profile Header ── */}
        <View style={styles.profileHeader}>
          <View style={styles.profileLeft}>
            <View style={styles.avatarSilhouetteWrap}>
              <View style={styles.avatarSilhouette}>
                <GloIcon name="userSilhouette" size={50} color="#767D84" />
              </View>
              <View style={styles.avatarOnlineBadge} />
            </View>
            <View style={styles.profileMeta}>
              <Text style={styles.profileName}>{firstName}</Text>
              <Text style={styles.profileSubtitle}>
                {user?.agentId ? `Agent ID: ${user.agentId} · ` : ''}
                {unreadCount > 0
                  ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}`
                  : 'No notifications'}
              </Text>
            </View>
          </View>

          <View style={styles.profileRight}>
            <View style={styles.brandWordmark}>
              <Text style={styles.brandLogoMain}>relay</Text>
              <Text style={styles.brandLogoSub}>S Y S T E M S</Text>
            </View>
            <View style={styles.headerIconsRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Settings"
                onPress={() => showToast(`Signed in as ${user?.email || 'agent'}`)}
                style={styles.headerTinyIcon}>
                <GloIcon name="settings" size={16} color="#9BA5AE" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Help"
                onPress={() => showToast('Click a contact to chat or tap the phone icon to dial.')}
                style={styles.headerTinyIcon}>
                <GloIcon name="help" size={16} color="#9BA5AE" />
              </Pressable>
            </View>
          </View>
        </View>

        {/* ── Status / Updates Strip ── */}
        <Pressable
          onPress={() => showToast('All services connected and up to date.')}
          style={styles.statusStrip}>
          <GloIcon name="refresh" size={14} color={GloColors.blue} />
          <Text style={styles.statusStripText}>
            {statusBanner || 'Updates available'}
          </Text>
        </Pressable>

        {/* ── Primary Blue Action Toolbar ── */}
        <View style={styles.toolbar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.toolbarScroll}>
            {toolbarActions.map((action) => (
              <Pressable
                key={action.key}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                onPress={action.onPress}
                style={({ hovered }: { hovered?: boolean }) => [
                  styles.toolbarItem,
                  hovered && styles.toolbarItemHover,
                ]}>
                <View style={styles.toolbarIconWrap}>
                  <GloIcon name={action.icon} size={22} color="#FFFFFF" />
                  {action.dot && <View style={styles.toolbarOrangeDot} />}
                </View>
                <Text style={styles.toolbarLabel}>{action.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More options"
            onPress={() => showToast('Use the blue rail to jump between Agent Panel, Chats, and Contacts.')}
            style={styles.toolbarOverflow}>
            <GloIcon name="moreVertical" size={20} color="#FFFFFF" />
          </Pressable>
        </View>

        {/* ── Search & Department Filter Row ── */}
        <View style={styles.searchRow}>
          <GloIcon name="search" size={18} color="#68727B" />
          <TextInput
            accessibilityLabel="Search contacts"
            value={search}
            onChangeText={setSearch}
            placeholder="Search contacts"
            placeholderTextColor="#B3BCC4"
            style={[styles.searchInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as never)]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filter by department"
            onPress={() => setDepartmentOpen((open) => !open)}
            style={styles.deptBtn}>
            <Text style={styles.deptText}>{department}</Text>
            <GloIcon name={departmentOpen ? 'chevronUp' : 'chevronDown'} size={16} color="#6E7881" />
          </Pressable>

          {departmentOpen && (
            <View style={styles.deptDropdown}>
              {filterOptions.map((dept) => (
                <Pressable
                  key={dept}
                  onPress={() => {
                    setDepartment(dept);
                    setDepartmentOpen(false);
                  }}
                  style={[styles.deptOption, department === dept && styles.deptOptionActive]}>
                  <Text style={[styles.deptOptionText, department === dept && styles.deptOptionTextActive]}>
                    {dept}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        {/* ── Contacts Directory List ── */}
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {agentsLoading && filteredContacts.length === 0 ? (
            <Text style={styles.emptyText}>Loading contacts…</Text>
          ) : null}
          {!agentsLoading && filteredContacts.length === 0 ? (
            <Text style={styles.emptyText}>No contacts match your search.</Text>
          ) : null}

          {filteredContacts.map((contact) => (
            <Pressable
              key={contact.id}
              onPress={() => {
                void openContactChat(contact);
              }}
              style={({ hovered }: { hovered?: boolean }) => [
                styles.contactRow,
                hovered && styles.contactRowHover,
              ]}>
              <View style={styles.contactAvatarWrap}>
                <View style={styles.contactAvatar}>
                  <Text style={styles.contactInitials}>{contact.initials}</Text>
                </View>
                <View
                  style={[
                    styles.contactPresenceDot,
                    { backgroundColor: contact.online ? GloColors.online : GloColors.offline },
                  ]}
                />
              </View>

              <View style={styles.contactInfo}>
                <Text numberOfLines={1} style={styles.contactName}>
                  {contact.name}
                </Text>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Call ${contact.name}`}
                onPress={(e) => {
                  e.stopPropagation?.();
                  callContact(contact);
                }}
                style={styles.deskPhoneBtn}>
                <GloIcon
                  name="deskPhone"
                  size={24}
                  color={GloColors.blue}
                  accentColor={contact.accentColor}
                />
              </Pressable>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <ConferenceModal
        visible={conferenceOpen}
        onClose={() => setConferenceOpen(false)}
        onAction={showToast}
      />
      <MeetingModal
        visible={meetingOpen}
        onClose={() => setMeetingOpen(false)}
        onAction={showToast}
      />
      <VoicemailModal
        visible={voicemailOpen}
        onClose={() => setVoicemailOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: GloColors.white,
  },
  page: {
    flex: 1,
    backgroundColor: GloColors.white,
  },

  /* Desktop Menu Bar */
  menuBar: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E9ED',
    backgroundColor: '#FFFFFF',
    zIndex: 30,
    position: 'relative',
  },
  menuItem: {
    paddingHorizontal: 10,
    height: 26,
    justifyContent: 'center',
    borderRadius: 3,
  },
  menuItemActive: {
    backgroundColor: GloColors.blueSoft,
  },
  menuItemText: {
    color: '#2B343B',
    fontSize: 12.5,
  },
  menuDropdown: {
    position: 'absolute',
    top: 29,
    left: 10,
    minWidth: 168,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 4,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 6,
    zIndex: 40,
  },
  menuOption: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  menuOptionText: {
    color: GloColors.text,
    fontSize: 12.5,
  },

  /* Profile Header */
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
  },
  profileLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    flex: 1,
  },
  avatarSilhouetteWrap: {
    position: 'relative',
    width: 68,
    height: 68,
  },
  avatarSilhouette: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#E4E7EA',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  avatarOnlineBadge: {
    position: 'absolute',
    right: 1,
    bottom: 2,
    width: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: GloColors.online,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  profileMeta: {
    gap: 3,
    flex: 1,
  },
  profileName: {
    color: GloColors.blue,
    fontSize: 22,
    fontWeight: '400',
    letterSpacing: 0.1,
  },
  profileSubtitle: {
    color: GloColors.textSecondary,
    fontSize: 13,
  },
  profileRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  brandWordmark: {
    alignItems: 'flex-end',
  },
  brandLogoMain: {
    color: GloColors.blue,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.6,
    lineHeight: 24,
  },
  brandLogoSub: {
    color: '#A5B0BA',
    fontSize: 8,
    fontWeight: '600',
    letterSpacing: 1.8,
  },
  headerIconsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTinyIcon: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
  },

  /* Status Strip */
  statusStrip: {
    height: 34,
    backgroundColor: '#EAECEF',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#DFE4E8',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 14,
    gap: 8,
  },
  statusStripText: {
    color: '#2B343B',
    fontSize: 12.5,
  },

  /* Blue Action Toolbar */
  toolbar: {
    backgroundColor: GloColors.blue,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 62,
    paddingHorizontal: 4,
  },
  toolbarScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  toolbarItem: {
    minWidth: 68,
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 4,
  },
  toolbarItemHover: {
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  toolbarIconWrap: {
    position: 'relative',
  },
  toolbarOrangeDot: {
    position: 'absolute',
    top: -1,
    right: -3,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: GloColors.amber,
    borderWidth: 1.2,
    borderColor: GloColors.blue,
  },
  toolbarLabel: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '400',
  },
  toolbarOverflow: {
    marginLeft: 'auto',
    width: 36,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Search & Filter Row */
  searchRow: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10,
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E9ED',
    position: 'relative',
    zIndex: 20,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: GloColors.text,
    height: 36,
  },
  deptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 6,
    height: 34,
  },
  deptText: {
    color: '#34404A',
    fontSize: 13.5,
  },
  deptDropdown: {
    position: 'absolute',
    top: 46,
    right: 12,
    minWidth: 170,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 4,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 6,
    zIndex: 30,
  },
  deptOption: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  deptOptionActive: {
    backgroundColor: GloColors.blueSoft,
  },
  deptOptionText: {
    color: GloColors.text,
    fontSize: 13,
  },
  deptOptionTextActive: {
    color: GloColors.blueDark,
    fontWeight: '600',
  },

  /* Contacts List */
  list: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  listContent: {
    paddingBottom: 24,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#ECEFF2',
    backgroundColor: '#FFFFFF',
    gap: 14,
  },
  contactRowHover: {
    backgroundColor: GloColors.bluePale,
  },
  contactAvatarWrap: {
    position: 'relative',
    width: 44,
    height: 44,
  },
  contactAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: GloColors.avatarGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactInitials: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '400',
    letterSpacing: 0.3,
  },
  contactPresenceDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  contactInfo: {
    flex: 1,
  },
  contactName: {
    color: '#222B32',
    fontSize: 15,
    fontWeight: '400',
  },
  deskPhoneBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
  },
  emptyText: {
    textAlign: 'center',
    color: GloColors.textSecondary,
    fontSize: 13,
    paddingVertical: 36,
  },
});
