import { useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { GloIcon } from '@/components/glocom-icons';
import { GloColors } from '@/constants/theme';
import { useOnlineAgents } from '@/hooks/use-online-agents';

type BaseModalProps = {
  visible: boolean;
  onClose: () => void;
  onAction?: (message: string) => void;
};

const AUDIO_OPTIONS = ['Softphone (default)', 'Speakerphone', 'Headset'];
const MEETING_TYPES = ['Instant Meeting', 'Scheduled Meeting'];

export function ConferenceModal({ visible, onClose, onAction }: BaseModalProps) {
  const { agents } = useOnlineAgents();
  const [selectedRoom, setSelectedRoom] = useState('');
  const [roomDropdownOpen, setRoomDropdownOpen] = useState(false);
  const [customRoom, setCustomRoom] = useState('');
  const [device, setDevice] = useState('Softphone (default)');
  const [deviceDropdownOpen, setDeviceDropdownOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const selectedAgents = agents.filter((a) => selectedIds.includes(a.id));

  function toggleAgent(id: string) {
    setSelectedIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  function handleJoin() {
    const room = customRoom.trim() || selectedRoom || 'Conference Room';
    onAction?.(
      selectedAgents.length > 0
        ? `Joined ${room} via ${device} with ${selectedAgents.map((a) => a.displayName).join(', ')}.`
        : `Joined ${room} via ${device}.`
    );
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.dialogSmall} onPress={(e) => e.stopPropagation?.()}>
          {/* Window Title Bar */}
          <View style={styles.windowBar}>
            <View style={styles.windowTitleRow}>
              <View style={styles.miniBrandDot}>
                <Text style={styles.miniBrandText}>G</Text>
              </View>
              <Text style={styles.windowTitle}>Conference</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close conference" onPress={onClose} style={styles.windowCloseBtn}>
              <Text style={styles.windowCloseText}>✕</Text>
            </Pressable>
          </View>

          {/* Blue Header */}
          <View style={styles.blueBar}>
            <View style={styles.blueBarLeft}>
              <Text style={styles.lockGlyph}>🔓</Text>
              <Text style={styles.blueBarTitle}>Conference</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add contacts"
              onPress={() => setPickerOpen((v) => !v)}
              style={styles.headerActionBtn}>
              <Text style={styles.headerActionGlyph}>👤+</Text>
            </Pressable>
          </View>

          {/* Body */}
          <View style={styles.modalBody}>
            {/* Conference Dropdown */}
            <View style={{ zIndex: 30 }}>
              <Pressable
                onPress={() => {
                  setRoomDropdownOpen((v) => !v);
                  setDeviceDropdownOpen(false);
                }}
                style={styles.selectBox}>
                <Text style={[styles.selectText, !selectedRoom && !customRoom && styles.selectPlaceholder]}>
                  {customRoom.trim() || selectedRoom || 'Please select conference...'}
                </Text>
                <GloIcon name="chevronDown" size={16} color="#9BA5AE" />
              </Pressable>
              {roomDropdownOpen && (
                <View style={styles.dropdownMenu}>
                  <TextInput
                    value={customRoom}
                    onChangeText={(val) => {
                      setCustomRoom(val);
                      setSelectedRoom('');
                    }}
                    placeholder="Type conference room name…"
                    placeholderTextColor="#9BA5AE"
                    style={[styles.dropdownInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as never)]}
                  />
                  {['Main Bridge', 'Team Huddle', 'Supervisor Room'].map((room) => (
                    <Pressable
                      key={room}
                      onPress={() => {
                        setSelectedRoom(room);
                        setCustomRoom('');
                        setRoomDropdownOpen(false);
                      }}
                      style={styles.dropdownItem}>
                      <Text style={styles.dropdownItemText}>{room}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>

            {/* Audio Device Dropdown */}
            <View style={{ zIndex: 20 }}>
              <Pressable
                onPress={() => {
                  setDeviceDropdownOpen((v) => !v);
                  setRoomDropdownOpen(false);
                }}
                style={styles.selectBox}>
                <Text style={styles.selectText}>{device}</Text>
                <GloIcon name="chevronDown" size={16} color="#9BA5AE" />
              </Pressable>
              {deviceDropdownOpen && (
                <View style={styles.dropdownMenu}>
                  {AUDIO_OPTIONS.map((opt) => (
                    <Pressable
                      key={opt}
                      onPress={() => {
                        setDevice(opt);
                        setDeviceDropdownOpen(false);
                      }}
                      style={styles.dropdownItem}>
                      <Text style={styles.dropdownItemText}>{opt}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>

            {/* Drop Contacts Area */}
            <Pressable onPress={() => setPickerOpen((v) => !v)} style={styles.dropArea}>
              {selectedAgents.length === 0 ? (
                <Text style={styles.dropPlaceholder}>Drop contacts here</Text>
              ) : (
                <View style={styles.selectedChipsWrap}>
                  {selectedAgents.map((ag) => (
                    <Pressable key={ag.id} onPress={() => toggleAgent(ag.id)} style={styles.contactChip}>
                      <Text style={styles.contactChipText}>{ag.displayName} ×</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </Pressable>

            {pickerOpen && (
              <ScrollView style={styles.contactPickerList}>
                {agents.length === 0 ? (
                  <Text style={styles.pickerEmpty}>No agents available</Text>
                ) : (
                  agents.map((ag) => {
                    const checked = selectedIds.includes(ag.id);
                    return (
                      <Pressable
                        key={ag.id}
                        onPress={() => toggleAgent(ag.id)}
                        style={[styles.pickerRow, checked && styles.pickerRowActive]}>
                        <View
                          style={[
                            styles.dot,
                            { backgroundColor: ag.online ? GloColors.online : GloColors.offline },
                          ]}
                        />
                        <Text style={styles.pickerName}>{ag.displayName}</Text>
                        <Text style={styles.pickerCheck}>{checked ? '✓' : ''}</Text>
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>
            )}

            {/* Buttons */}
            <View style={styles.pillBtnRow}>
              <Pressable accessibilityRole="button" onPress={handleJoin} style={styles.greenPillBtn}>
                <Text style={styles.pillBtnText}>Join</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onClose} style={styles.bluePillBtn}>
                <Text style={styles.pillBtnText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function MeetingModal({ visible, onClose, onAction }: BaseModalProps) {
  const { agents } = useOnlineAgents();
  const [meetingType, setMeetingType] = useState('Instant Meeting');
  const [typeDropdownOpen, setTypeDropdownOpen] = useState(false);
  const [isPublic, setIsPublic] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const selectedAgents = agents.filter((a) => selectedIds.includes(a.id));

  function toggleAgent(id: string) {
    setSelectedIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  function handleStart() {
    onAction?.(
      `${meetingType} started${isPublic ? ' (Public)' : ''}${
        selectedAgents.length > 0 ? ` with ${selectedAgents.map((a) => a.displayName).join(', ')}` : ''
      }.`
    );
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.dialogSmall} onPress={(e) => e.stopPropagation?.()}>
          {/* Window Title Bar */}
          <View style={styles.windowBar}>
            <View style={styles.windowTitleRow}>
              <View style={styles.miniBrandDot}>
                <Text style={styles.miniBrandText}>G</Text>
              </View>
              <Text style={styles.windowTitle}>Meeting</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close meeting" onPress={onClose} style={styles.windowCloseBtn}>
              <Text style={styles.windowCloseText}>✕</Text>
            </Pressable>
          </View>

          {/* Blue Header */}
          <View style={styles.blueBar}>
            <Text style={styles.blueBarTitle}>Meeting</Text>
            <View style={styles.blueBarIcons}>
              <Pressable onPress={() => setMeetingType('Scheduled Meeting')} style={styles.headerActionBtn}>
                <Text style={styles.headerActionGlyph}>📅</Text>
              </Pressable>
              <Pressable onPress={() => setPickerOpen((v) => !v)} style={styles.headerActionBtn}>
                <Text style={styles.headerActionGlyph}>📋</Text>
              </Pressable>
              <Pressable onPress={() => setMeetingType('Instant Meeting')} style={styles.headerActionBtn}>
                <Text style={styles.headerActionGlyph}>🖥</Text>
              </Pressable>
            </View>
          </View>

          {/* Body */}
          <View style={styles.modalBody}>
            {/* Meeting Type Dropdown */}
            <View style={{ zIndex: 30 }}>
              <Pressable
                onPress={() => setTypeDropdownOpen((v) => !v)}
                style={styles.selectBox}>
                <Text style={styles.selectText}>{meetingType}</Text>
                <GloIcon name="chevronDown" size={16} color="#9BA5AE" />
              </Pressable>
              {typeDropdownOpen && (
                <View style={styles.dropdownMenu}>
                  {MEETING_TYPES.map((type) => (
                    <Pressable
                      key={type}
                      onPress={() => {
                        setMeetingType(type);
                        setTypeDropdownOpen(false);
                      }}
                      style={styles.dropdownItem}>
                      <Text style={styles.dropdownItemText}>{type}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>

            {/* Public Checkbox */}
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isPublic }}
              onPress={() => setIsPublic((v) => !v)}
              style={styles.checkboxRow}>
              <View style={[styles.checkboxBox, isPublic && styles.checkboxBoxChecked]}>
                {isPublic && <Text style={styles.checkboxTick}>✓</Text>}
              </View>
              <Text style={styles.checkboxLabel}>Public (anyone can join)</Text>
            </Pressable>

            {/* Drop Contacts Area */}
            <Pressable onPress={() => setPickerOpen((v) => !v)} style={styles.dropArea}>
              {selectedAgents.length === 0 ? (
                <Text style={styles.dropPlaceholder}>Drop contacts here</Text>
              ) : (
                <View style={styles.selectedChipsWrap}>
                  {selectedAgents.map((ag) => (
                    <Pressable key={ag.id} onPress={() => toggleAgent(ag.id)} style={styles.contactChip}>
                      <Text style={styles.contactChipText}>{ag.displayName} ×</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </Pressable>

            {pickerOpen && (
              <ScrollView style={styles.contactPickerList}>
                {agents.length === 0 ? (
                  <Text style={styles.pickerEmpty}>No agents available</Text>
                ) : (
                  agents.map((ag) => {
                    const checked = selectedIds.includes(ag.id);
                    return (
                      <Pressable
                        key={ag.id}
                        onPress={() => toggleAgent(ag.id)}
                        style={[styles.pickerRow, checked && styles.pickerRowActive]}>
                        <View
                          style={[
                            styles.dot,
                            { backgroundColor: ag.online ? GloColors.online : GloColors.offline },
                          ]}
                        />
                        <Text style={styles.pickerName}>{ag.displayName}</Text>
                        <Text style={styles.pickerCheck}>{checked ? '✓' : ''}</Text>
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>
            )}

            {/* Buttons */}
            <View style={styles.pillBtnRow}>
              <Pressable accessibilityRole="button" onPress={handleStart} style={styles.greenPillBtn}>
                <Text style={styles.pillBtnText}>Start</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onClose} style={styles.bluePillBtn}>
                <Text style={styles.pillBtnText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function VoicemailModal({ visible, onClose }: Omit<BaseModalProps, 'onAction'>) {
  const [tab, setTab] = useState<'new' | 'old'>('new');

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.dialogLarge} onPress={(e) => e.stopPropagation?.()}>
          {/* Window Title Bar */}
          <View style={styles.windowBar}>
            <View style={styles.windowTitleRow}>
              <View style={styles.miniBrandDot}>
                <Text style={styles.miniBrandText}>G</Text>
              </View>
              <Text style={styles.windowTitle}>Voicemail</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close voicemail" onPress={onClose} style={styles.windowCloseBtn}>
              <Text style={styles.windowCloseText}>✕</Text>
            </Pressable>
          </View>

          {/* Blue Header */}
          <View style={styles.blueBar}>
            <Text style={styles.blueBarTitle}>Voicemail</Text>
          </View>

          {/* Segmented Tabs */}
          <View style={styles.vmTabsWrap}>
            <Pressable
              onPress={() => setTab('new')}
              style={[styles.vmTab, tab === 'new' && styles.vmTabActive]}>
              <Text style={[styles.vmTabText, tab === 'new' && styles.vmTabTextActive]}>
                NEW MESSAGES (0)
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setTab('old')}
              style={[styles.vmTab, tab === 'old' && styles.vmTabActive]}>
              <Text style={[styles.vmTabText, tab === 'old' && styles.vmTabTextActive]}>
                OLD MESSAGES (0)
              </Text>
            </Pressable>
          </View>

          {/* Table Header */}
          <View style={styles.vmHeader}>
            <Text style={[styles.vmHeaderCell, { flex: 1.2 }]}>Caller</Text>
            <Text style={[styles.vmHeaderCell, { flex: 1.2 }]}>Date</Text>
            <Text style={[styles.vmHeaderCell, { flex: 1, borderRightWidth: 0 }]}>Duration</Text>
          </View>

          {/* Empty Body matching Screenshot 3 */}
          <View style={styles.vmBodyWhite} />
          <View style={styles.vmFooterArea}>
            <Text style={styles.vmEmptyText}>
              {tab === 'new' ? "You don't have new voicemail" : "You don't have old voicemail"}
            </Text>
            <View style={styles.vmLegend}>
              <Text style={styles.vmUrgentMark}>!</Text>
              <Text style={styles.vmLegendText}>- Indicates urgent voicemail</Text>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 25, 38, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  dialogSmall: {
    width: '100%',
    maxWidth: 370,
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#CBD4DD',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
    elevation: 12,
  },
  dialogLarge: {
    width: '100%',
    maxWidth: 740,
    minHeight: 460,
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#CBD4DD',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
    elevation: 12,
  },
  windowBar: {
    height: 36,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 12,
    paddingRight: 6,
  },
  windowTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniBrandDot: {
    width: 18,
    height: 18,
    borderRadius: 4,
    backgroundColor: GloColors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniBrandText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  windowTitle: {
    color: '#2B343B',
    fontSize: 13,
  },
  windowCloseBtn: {
    width: 30,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  windowCloseText: {
    color: '#34404A',
    fontSize: 15,
  },
  blueBar: {
    height: 46,
    backgroundColor: GloColors.blue,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  blueBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lockGlyph: {
    fontSize: 16,
  },
  blueBarTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '400',
  },
  blueBarIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerActionBtn: {
    padding: 4,
  },
  headerActionGlyph: {
    color: '#FFFFFF',
    fontSize: 16,
  },
  modalBody: {
    padding: 18,
    gap: 14,
    backgroundColor: '#FFFFFF',
  },
  selectBox: {
    height: 42,
    borderWidth: 1,
    borderColor: '#AEB6BD',
    borderRadius: 9,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
  },
  selectText: {
    color: '#2B343B',
    fontSize: 14,
  },
  selectPlaceholder: {
    color: '#5C6670',
  },
  dropdownMenu: {
    position: 'absolute',
    top: 44,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD4DD',
    borderRadius: 6,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 40,
  },
  dropdownInput: {
    height: 34,
    marginHorizontal: 8,
    marginVertical: 4,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#DCE3E8',
    borderRadius: 4,
    fontSize: 13,
    color: '#2B343B',
  },
  dropdownItem: {
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  dropdownItemText: {
    color: '#2B343B',
    fontSize: 13.5,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 2,
  },
  checkboxBox: {
    width: 18,
    height: 18,
    borderWidth: 1.5,
    borderColor: '#768089',
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxBoxChecked: {
    borderColor: GloColors.blue,
    backgroundColor: GloColors.blue,
  },
  checkboxTick: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 14,
  },
  checkboxLabel: {
    color: '#4F5963',
    fontSize: 13.5,
  },
  dropArea: {
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  dropPlaceholder: {
    color: '#9BA5AE',
    fontSize: 18,
    fontStyle: 'italic',
    fontWeight: '300',
  },
  selectedChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  contactChip: {
    backgroundColor: GloColors.blueSoft,
    borderWidth: 1,
    borderColor: GloColors.blueBorder,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
  },
  contactChipText: {
    color: GloColors.blueDark,
    fontSize: 12,
    fontWeight: '600',
  },
  contactPickerList: {
    maxHeight: 130,
    borderWidth: 1,
    borderColor: '#DCE3E8',
    borderRadius: 6,
    backgroundColor: '#FAFBFD',
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F5',
  },
  pickerRowActive: {
    backgroundColor: GloColors.blueSoft,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  pickerName: {
    flex: 1,
    color: '#2B343B',
    fontSize: 13,
  },
  pickerCheck: {
    color: GloColors.blue,
    fontWeight: '700',
  },
  pickerEmpty: {
    color: '#8C96A0',
    fontSize: 12.5,
    textAlign: 'center',
    padding: 12,
  },
  pillBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
    marginTop: 2,
    marginBottom: 4,
  },
  greenPillBtn: {
    minWidth: 108,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#5EB229',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  bluePillBtn: {
    minWidth: 108,
    height: 38,
    borderRadius: 19,
    backgroundColor: GloColors.blue,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  pillBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '500',
  },

  /* ── Voicemail Styles ── */
  vmTabsWrap: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingVertical: 22,
    backgroundColor: '#FFFFFF',
  },
  vmTab: {
    paddingHorizontal: 16,
    height: 34,
    backgroundColor: '#F1F2F3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vmTabActive: {
    backgroundColor: '#76797C',
  },
  vmTabText: {
    color: '#76797C',
    fontSize: 12.5,
    fontWeight: '600',
  },
  vmTabTextActive: {
    color: '#FFFFFF',
  },
  vmHeader: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F2F3',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#E1E4E7',
  },
  vmHeaderCell: {
    paddingHorizontal: 14,
    color: '#2B343B',
    fontSize: 13,
    borderRightWidth: 1,
    borderRightColor: '#BFC5CA',
  },
  vmBodyWhite: {
    minHeight: 165,
    backgroundColor: '#FFFFFF',
  },
  vmFooterArea: {
    flex: 1,
    minHeight: 130,
    backgroundColor: '#F3F4F5',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    padding: 20,
  },
  vmEmptyText: {
    color: '#34404A',
    fontSize: 14.5,
  },
  vmLegend: {
    position: 'absolute',
    right: 16,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  vmUrgentMark: {
    color: '#D93025',
    fontSize: 15,
    fontWeight: '900',
  },
  vmLegendText: {
    color: '#5C6670',
    fontSize: 11.5,
  },
});
