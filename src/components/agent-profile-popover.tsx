import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { GloIcon } from '@/components/glocom-icons';
import { GloColors } from '@/constants/theme';
import { useQueues } from '@/hooks/use-queues';
import { useAuth } from '@/lib/auth';
import { useChatNotifications } from '@/lib/chat-notifications';

type AgentProfilePopoverProps = {
  visible: boolean;
  onClose: () => void;
};

export function AgentProfilePopover({ visible, onClose }: AgentProfilePopoverProps) {
  const { user, signOut } = useAuth();
  const { queues } = useQueues();
  const { conversations } = useChatNotifications();

  const { width } = useWindowDimensions();
  const isMobile = width < 760;

  if (!visible || !user) return null;

  // Real voice queues the user has joined (no hardcoded names!)
  const joinedVoiceQueues = queues.filter((q) => q.joined).map((q) => q.name);

  // Real messaging queues inferred strictly from active WhatsApp conversations
  const messagingQueues = Array.from(
    new Set(
      conversations
        .filter((c) => c.channel === 'whatsapp' && c.queueName)
        .map((c) => c.queueName as string)
    )
  );

  // Real workload counts for this user
  const activeInternalChats = conversations.filter(
    (c) => c.channel === 'internal' && c.status !== 'closed'
  ).length;
  const activeMessaging = conversations.filter(
    (c) => c.channel === 'whatsapp' && c.assignedAgentId === user.id && c.status !== 'closed'
  ).length;

  const chatLimit = 3;
  const emailLimit = 10;
  const messagingLimit = 5;
  const workloadPct = Math.min(
    100,
    Math.round(((activeInternalChats + activeMessaging) / (chatLimit + messagingLimit)) * 100)
  );

  const firstName = user.displayName.split(/\s+/)[0] || user.displayName;

  async function handleLogout() {
    onClose();
    await signOut();
  }

  return (
    <>
      {/* Transparent backdrop to dismiss popover on outside click */}
      <Pressable style={styles.backdrop} onPress={onClose} />

      <View style={[styles.card, isMobile && styles.cardMobile]}>
        {/* Close × */}
        <Pressable accessibilityRole="button" accessibilityLabel="Close profile" onPress={onClose} style={styles.closeBtn}>
          <Text style={styles.closeText}>✕</Text>
        </Pressable>

        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Header Avatar + Name + Availability */}
          <View style={styles.headerRow}>
            <View style={styles.avatarRing}>
              <View style={styles.avatarInner}>
                <GloIcon name="agentPanel" size={30} color="#FFFFFF" />
              </View>
              <View style={styles.onlineDot} />
            </View>

            <View style={styles.headerMeta}>
              <Text numberOfLines={1} style={styles.name}>{firstName}</Text>
              <View style={styles.statusLine}>
                <GloIcon name="agentPanel" size={13} color="#4A5560" />
                <Text style={styles.availableText}>Available</Text>
              </View>
            </View>
          </View>

          {/* Agent ID */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Agent ID</Text>
            <Text style={styles.sectionLink}>
              {user.agentId ? `Agent/${user.agentId}` : 'Not assigned'}
            </Text>
          </View>

          {/* Voice Queues */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Voice Queues</Text>
            {joinedVoiceQueues.length > 0 ? (
              <Text style={styles.sectionLink}>{joinedVoiceQueues.join(', ')}</Text>
            ) : (
              <Text style={styles.sectionEmpty}>Nothing</Text>
            )}
          </View>

          {/* Messaging Queues */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Messaging Queues</Text>
            {messagingQueues.length > 0 ? (
              <Text style={styles.sectionLink}>{messagingQueues.join(', ')}</Text>
            ) : (
              <Text style={styles.sectionEmpty}>Nothing</Text>
            )}
          </View>

          {/* Campaigns */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Campaigns</Text>
            <Text style={styles.sectionEmpty}>No Campaigns</Text>
          </View>

          {/* Workload */}
          <View style={styles.workloadSection}>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${workloadPct}%` as `${number}%` }]} />
            </View>
            <Text style={styles.workloadHeading}>
              Workload <Text style={styles.workloadPct}>({workloadPct}%)</Text>
            </Text>
            <View style={styles.workloadStats}>
              <Text style={styles.workloadItem}>
                Chat <Text style={styles.workloadCount}>{activeInternalChats}/{chatLimit}</Text>
              </Text>
              <Text style={styles.workloadItem}>
                Email <Text style={styles.workloadCount}>0/{emailLimit}</Text>
              </Text>
              <Text style={styles.workloadItem}>
                Messaging <Text style={styles.workloadCount}>{activeMessaging}/{messagingLimit}</Text>
              </Text>
            </View>
          </View>
        </ScrollView>

        {/* Bottom Actions: Exit & Agent Logout */}
        <View style={styles.footer}>
          <Pressable
            accessibilityRole="button"
            onPress={() => { void handleLogout(); }}
            style={styles.footerBtn}>
            <View style={styles.exitCircle}>
              <Text style={styles.exitX}>×</Text>
            </View>
            <Text style={styles.exitText}>Exit</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => { void handleLogout(); }}
            style={styles.footerBtn}>
            <GloIcon name="signOut" size={16} color={GloColors.blue} />
            <Text style={styles.logoutText}>Agent Logout</Text>
          </Pressable>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'fixed' as never,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 90,
  },
  card: {
    position: 'fixed' as never,
    left: 82,
    bottom: 14,
    width: 310,
    maxHeight: '86%' as never,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#DCE3E8',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 14,
    zIndex: 100,
    overflow: 'hidden',
  },
  cardMobile: {
    left: 12,
    right: 12,
    bottom: 72,
    width: 'auto' as never,
    maxHeight: '78%' as never,
  },
  closeBtn: {
    position: 'absolute',
    top: 10,
    right: 12,
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  closeText: {
    color: '#6C757D',
    fontSize: 16,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 14,
  },
  avatarRing: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 3,
    borderColor: GloColors.online,
    padding: 2,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInner: {
    width: '100%',
    height: '100%',
    borderRadius: 26,
    backgroundColor: GloColors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onlineDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: GloColors.online,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  headerMeta: {
    flex: 1,
    gap: 3,
  },
  name: {
    color: '#1F2933',
    fontSize: 20,
    fontWeight: '500',
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  availableText: {
    color: GloColors.online,
    fontSize: 14,
    fontWeight: '500',
  },
  section: {
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#E8EDF2',
    gap: 5,
  },
  sectionLabel: {
    color: '#2B343B',
    fontSize: 13.5,
    fontWeight: '500',
  },
  sectionLink: {
    color: GloColors.blue,
    fontSize: 13.5,
    lineHeight: 19,
  },
  sectionEmpty: {
    color: '#9BA5AE',
    fontSize: 13,
  },
  workloadSection: {
    paddingTop: 14,
    gap: 8,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#E5E7EA',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: GloColors.online,
  },
  workloadHeading: {
    color: '#2B343B',
    fontSize: 13.5,
    fontWeight: '500',
  },
  workloadPct: {
    color: GloColors.online,
  },
  workloadStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  workloadItem: {
    color: '#2B343B',
    fontSize: 13,
  },
  workloadCount: {
    color: GloColors.blue,
    fontWeight: '500',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#E8EDF2',
    backgroundColor: '#FFFFFF',
  },
  footerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  exitCircle: {
    width: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: '#C62828',
    alignItems: 'center',
    justifyContent: 'center',
  },
  exitX: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 14,
  },
  exitText: {
    color: '#2B343B',
    fontSize: 13.5,
    fontWeight: '500',
  },
  logoutText: {
    color: '#2B343B',
    fontSize: 13.5,
    fontWeight: '500',
  },
});
