import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { GloIcon } from '@/components/glocom-icons';
import { GloColors } from '@/constants/theme';
import {
  createBannedCustomer,
  createCannedResponse,
  createWhatsAppTemplate,
  deleteBannedCustomer,
  deleteCannedResponse,
  deleteWhatsAppTemplate,
  fetchBannedCustomers,
  fetchCannedResponses,
  fetchUserPreferences,
  fetchWhatsAppTemplates,
  updateUserPreferences,
  type BannedCustomerItem,
  type CannedResponseItem,
  type UserSettingsPrefs,
  type WhatsAppTemplateItem,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';

type SettingsSection =
  | 'application'
  | 'voiceSettings'
  | 'voiceAlerts'
  | 'cannedResponses'
  | 'whatsappTemplates'
  | 'security'
  | 'emailSignatures';

type NavGroup = {
  title: string;
  items: { key: SettingsSection; label: string; external?: boolean }[];
};

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'General',
    items: [{ key: 'application', label: 'Application Settings', external: true }],
  },
  {
    title: 'Voice',
    items: [
      { key: 'voiceSettings', label: 'Voice Settings', external: true },
      { key: 'voiceAlerts', label: 'Voice Alerts', external: true },
    ],
  },
  {
    title: 'Messaging',
    items: [
      { key: 'cannedResponses', label: 'Canned Responses' },
      { key: 'whatsappTemplates', label: 'WhatsApp Templates' },
      { key: 'security', label: 'Security' },
      { key: 'emailSignatures', label: 'Email Signatures' },
    ],
  },
];

export default function SettingsScreen() {
  const { user, token } = useAuth();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= 820;

  const [section, setSection] = useState<SettingsSection>('security');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Security / Banned Customers
  const [banned, setBanned] = useState<BannedCustomerItem[]>([]);
  const [showBanForm, setShowBanForm] = useState(false);
  const [banName, setBanName] = useState('');
  const [banEmail, setBanEmail] = useState('');
  const [banCustomerId, setBanCustomerId] = useState('');
  const [banIp, setBanIp] = useState('');
  const [banReason, setBanReason] = useState('');

  // Canned Responses
  const [canned, setCanned] = useState<CannedResponseItem[]>([]);
  const [canShortcut, setCanShortcut] = useState('');
  const [canTitle, setCanTitle] = useState('');
  const [canBody, setCanBody] = useState('');

  // WhatsApp Templates
  const [templates, setTemplates] = useState<WhatsAppTemplateItem[]>([]);
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState<'Utility' | 'Support' | 'Marketing'>('Utility');
  const [tplBody, setTplBody] = useState('');

  // Preferences & Signature
  const [prefs, setPrefs] = useState<UserSettingsPrefs>({
    desktopNotifications: true,
    soundAlerts: true,
    autoAnswer: false,
    ringtone: 'Classic Ring',
    voiceAlertOnQueueWait: true,
    emailSignature: '',
  });
  const [saving, setSaving] = useState(false);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2800);
  };

  const loadAll = useCallback(async () => {
    if (!token) return;
    try {
      const [bList, cList, tList, pData] = await Promise.all([
        fetchBannedCustomers(token),
        fetchCannedResponses(token),
        fetchWhatsAppTemplates(token),
        fetchUserPreferences(token),
      ]);
      setBanned(bList);
      setCanned(cList);
      setTemplates(tList);
      setPrefs(pData);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load settings.');
    }
  }, [token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const term = search.trim().toLowerCase();

  const filteredBanned = useMemo(() => {
    if (!term) return banned;
    return banned.filter(
      (b) =>
        b.name.toLowerCase().includes(term) ||
        b.email.toLowerCase().includes(term) ||
        b.customerId.toLowerCase().includes(term) ||
        b.ipAddress.toLowerCase().includes(term) ||
        b.reason.toLowerCase().includes(term)
    );
  }, [banned, term]);

  const filteredCanned = useMemo(() => {
    if (!term) return canned;
    return canned.filter(
      (c) =>
        c.shortcut.toLowerCase().includes(term) ||
        c.title.toLowerCase().includes(term) ||
        c.body.toLowerCase().includes(term)
    );
  }, [canned, term]);

  const filteredTemplates = useMemo(() => {
    if (!term) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(term) ||
        t.category.toLowerCase().includes(term) ||
        t.body.toLowerCase().includes(term)
    );
  }, [templates, term]);

  async function handleAddBan() {
    if (!token || !banName.trim()) return;
    setSaving(true);
    try {
      const created = await createBannedCustomer(
        {
          name: banName.trim(),
          email: banEmail.trim(),
          customerId: banCustomerId.trim(),
          ipAddress: banIp.trim(),
          reason: banReason.trim(),
        },
        token
      );
      setBanned((cur) => [created, ...cur]);
      setBanName('');
      setBanEmail('');
      setBanCustomerId('');
      setBanIp('');
      setBanReason('');
      setShowBanForm(false);
      notify('Customer added to banned list.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to ban customer.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUnban(id: string) {
    if (!token) return;
    try {
      await deleteBannedCustomer(id, token);
      setBanned((cur) => cur.filter((b) => b.id !== id));
      notify('Customer removed from banned list.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove entry.');
    }
  }

  async function handleAddCanned() {
    if (!token || !canShortcut.trim() || !canTitle.trim() || !canBody.trim()) return;
    setSaving(true);
    try {
      const created = await createCannedResponse(
        { shortcut: canShortcut.trim(), title: canTitle.trim(), body: canBody.trim() },
        token
      );
      setCanned((cur) => [...cur, created]);
      setCanShortcut('');
      setCanTitle('');
      setCanBody('');
      notify('Canned response saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save canned response.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteCanned(id: string) {
    if (!token) return;
    try {
      await deleteCannedResponse(id, token);
      setCanned((cur) => cur.filter((c) => c.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete canned response.');
    }
  }

  async function handleAddTemplate() {
    if (!token || !tplName.trim() || !tplBody.trim()) return;
    setSaving(true);
    try {
      const created = await createWhatsAppTemplate(
        { name: tplName.trim(), category: tplCategory, body: tplBody.trim() },
        token
      );
      setTemplates((cur) => [created, ...cur]);
      setTplName('');
      setTplBody('');
      notify('WhatsApp template saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save template.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteTemplate(id: string) {
    if (!token) return;
    try {
      await deleteWhatsAppTemplate(id, token);
      setTemplates((cur) => cur.filter((t) => t.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete template.');
    }
  }

  async function handleTogglePref(patch: Partial<UserSettingsPrefs>) {
    if (!token) return;
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      const saved = await updateUserPreferences(patch, token);
      setPrefs(saved);
      notify('Settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save setting.');
    }
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={[styles.shell, wide && styles.shellWide, !wide && { paddingBottom: 72 + insets.bottom }]}>
        {/* ══════════════ LEFT SETTINGS MENU (Screenshot) ══════════════ */}
        <View style={[styles.menuCol, wide && styles.menuColWide]}>
          <Text style={styles.menuHeading}>Settings</Text>
          <ScrollView showsVerticalScrollIndicator={false}>
            {NAV_GROUPS.map((group) => (
              <View key={group.title} style={styles.groupBlock}>
                <Text style={styles.groupTitle}>{group.title}</Text>
                {group.items.map((item) => {
                  const active = section === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() => {
                        setSection(item.key);
                        setSearch('');
                      }}
                      style={[styles.navRow, active && styles.navRowActive]}>
                      <Text style={[styles.navRowText, active && styles.navRowTextActive]}>
                        {item.label}
                      </Text>
                      {item.external && <Text style={styles.externalGlyph}>↗</Text>}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </View>

        {/* ══════════════ RIGHT CONTENT AREA ══════════════ */}
        <ScrollView contentContainerStyle={styles.contentCol} showsVerticalScrollIndicator={false}>
          {!!toast && <Text style={styles.toast}>{toast}</Text>}
          {!!error && <Text style={styles.errorBanner}>{error}</Text>}

          {/* ── SECURITY / BANNED CUSTOMERS (Screenshot) ── */}
          {section === 'security' && (
            <View style={styles.sectionWrap}>
              <View style={styles.contentHeader}>
                <Text style={styles.contentTitle}>Banned Customers</Text>
                <View style={styles.headerRight}>
                  <View style={styles.searchPill}>
                    <TextInput
                      value={search}
                      onChangeText={setSearch}
                      placeholder="Search"
                      placeholderTextColor="#9BA5AE"
                      style={[styles.searchInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as never)]}
                    />
                    <GloIcon name="search" size={16} color="#9BA5AE" />
                  </View>
                  <Pressable onPress={() => { void loadAll(); }} style={styles.refreshIconBtn}>
                    <GloIcon name="refresh" size={17} color={GloColors.blue} />
                  </Pressable>
                  <Pressable onPress={() => setShowBanForm((v) => !v)} style={styles.primaryBtn}>
                    <Text style={styles.primaryBtnText}>{showBanForm ? 'Cancel' : '+ Ban Customer'}</Text>
                  </Pressable>
                </View>
              </View>

              {showBanForm && (
                <View style={styles.formCard}>
                  <Text style={styles.formTitle}>Ban Customer</Text>
                  <View style={styles.formGrid}>
                    <TextInput value={banName} onChangeText={setBanName} placeholder="Name *" placeholderTextColor="#9BA5AE" style={styles.input} />
                    <TextInput value={banEmail} onChangeText={setBanEmail} placeholder="Email" placeholderTextColor="#9BA5AE" style={styles.input} />
                    <TextInput value={banCustomerId} onChangeText={setBanCustomerId} placeholder="Customer ID / Phone" placeholderTextColor="#9BA5AE" style={styles.input} />
                    <TextInput value={banIp} onChangeText={setBanIp} placeholder="IP address" placeholderTextColor="#9BA5AE" style={styles.input} />
                  </View>
                  <TextInput value={banReason} onChangeText={setBanReason} placeholder="Ban reason" placeholderTextColor="#9BA5AE" style={styles.input} />
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                    <Pressable disabled={!banName.trim() || saving} onPress={() => { void handleAddBan(); }} style={styles.primaryBtn}>
                      <Text style={styles.primaryBtnText}>{saving ? 'Saving…' : 'Save Ban'}</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              <View style={styles.tableCard}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ minWidth: '100%' }}>
                  <View style={{ flex: 1, minWidth: 820 }}>
                    <View style={styles.tableHeaderRow}>
                      <Text style={[styles.th, { flex: 1.1 }]}>Name ↑↓</Text>
                      <Text style={[styles.th, { flex: 1.1 }]}>Email ↑↓</Text>
                      <Text style={[styles.th, { flex: 0.7 }]}>ID</Text>
                      <Text style={[styles.th, { flex: 0.9 }]}>IP address</Text>
                      <Text style={[styles.th, { flex: 0.9 }]}>Start date ↑↓</Text>
                      <Text style={[styles.th, { flex: 0.9 }]}>End date ↑↓</Text>
                      <Text style={[styles.th, { flex: 1.1 }]}>Ban reason</Text>
                      <Text style={[styles.th, { flex: 1.0 }]}>Banned by ↑↓</Text>
                      <Text style={[styles.th, { flex: 0.8, borderRightWidth: 0 }]}>Actions</Text>
                    </View>
                    {filteredBanned.length === 0 ? (
                      <Text style={styles.emptyUsers}>No users</Text>
                    ) : (
                      filteredBanned.map((b, idx) => (
                        <View key={b.id} style={[styles.tr, idx % 2 === 1 && styles.trZebra]}>
                          <Text numberOfLines={1} style={[styles.td, { flex: 1.1, fontWeight: '600' }]}>{b.name}</Text>
                          <Text numberOfLines={1} style={[styles.td, { flex: 1.1 }]}>{b.email || '—'}</Text>
                          <Text numberOfLines={1} style={[styles.td, { flex: 0.7 }]}>{b.customerId || '—'}</Text>
                          <Text numberOfLines={1} style={[styles.td, { flex: 0.9 }]}>{b.ipAddress || '—'}</Text>
                          <Text style={[styles.td, { flex: 0.9 }]}>{new Date(b.startDate).toLocaleDateString()}</Text>
                          <Text style={[styles.td, { flex: 0.9 }]}>{b.endDate ? new Date(b.endDate).toLocaleDateString() : 'Permanent'}</Text>
                          <Text numberOfLines={1} style={[styles.td, { flex: 1.1 }]}>{b.reason || '—'}</Text>
                          <Text numberOfLines={1} style={[styles.td, { flex: 1.0 }]}>{b.bannedByName}</Text>
                          <View style={[styles.tdAction, { flex: 0.8 }]}>
                            <Pressable onPress={() => { void handleUnban(b.id); }} style={styles.dangerBtn}>
                              <Text style={styles.dangerBtnText}>Unban</Text>
                            </Pressable>
                          </View>
                        </View>
                      ))
                    )}
                  </View>
                </ScrollView>
              </View>
            </View>
          )}

          {/* ── CANNED RESPONSES ── */}
          {section === 'cannedResponses' && (
            <View style={styles.sectionWrap}>
              <View style={styles.contentHeader}>
                <Text style={styles.contentTitle}>Canned Responses</Text>
                <View style={styles.searchPill}>
                  <TextInput value={search} onChangeText={setSearch} placeholder="Search" placeholderTextColor="#9BA5AE" style={styles.searchInput} />
                  <GloIcon name="search" size={16} color="#9BA5AE" />
                </View>
              </View>

              <View style={styles.formCard}>
                <Text style={styles.formTitle}>Add Quick Reply</Text>
                <View style={styles.formGrid}>
                  <TextInput value={canShortcut} onChangeText={setCanShortcut} placeholder="Shortcut (e.g. /greet)" placeholderTextColor="#9BA5AE" style={styles.input} />
                  <TextInput value={canTitle} onChangeText={setCanTitle} placeholder="Title (e.g. Morning Greeting)" placeholderTextColor="#9BA5AE" style={styles.input} />
                </View>
                <TextInput value={canBody} onChangeText={setCanBody} placeholder="Message text…" placeholderTextColor="#9BA5AE" multiline style={[styles.input, { minHeight: 64 }]} />
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                  <Pressable disabled={!canShortcut.trim() || !canTitle.trim() || !canBody.trim() || saving} onPress={() => { void handleAddCanned(); }} style={styles.primaryBtn}>
                    <Text style={styles.primaryBtnText}>Save Response</Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.tableCard}>
                <View style={styles.tableHeaderRow}>
                  <Text style={[styles.th, { flex: 0.9 }]}>Shortcut</Text>
                  <Text style={[styles.th, { flex: 1.1 }]}>Title</Text>
                  <Text style={[styles.th, { flex: 2.2 }]}>Message</Text>
                  <Text style={[styles.th, { flex: 0.7, borderRightWidth: 0 }]}>Actions</Text>
                </View>
                {filteredCanned.length === 0 ? (
                  <Text style={styles.emptyUsers}>No canned responses yet</Text>
                ) : (
                  filteredCanned.map((c, idx) => (
                    <View key={c.id} style={[styles.tr, idx % 2 === 1 && styles.trZebra]}>
                      <Text style={[styles.td, { flex: 0.9, color: GloColors.blue, fontWeight: '600' }]}>{c.shortcut}</Text>
                      <Text style={[styles.td, { flex: 1.1, fontWeight: '600' }]}>{c.title}</Text>
                      <Text numberOfLines={2} style={[styles.td, { flex: 2.2 }]}>{c.body}</Text>
                      <View style={[styles.tdAction, { flex: 0.7 }]}>
                        <Pressable onPress={() => { void handleDeleteCanned(c.id); }} style={styles.dangerBtn}>
                          <Text style={styles.dangerBtnText}>Delete</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </View>
          )}

          {/* ── WHATSAPP TEMPLATES ── */}
          {section === 'whatsappTemplates' && (
            <View style={styles.sectionWrap}>
              <View style={styles.contentHeader}>
                <Text style={styles.contentTitle}>WhatsApp Templates</Text>
              </View>
              <View style={styles.formCard}>
                <Text style={styles.formTitle}>Create Template</Text>
                <View style={styles.formGrid}>
                  <TextInput value={tplName} onChangeText={setTplName} placeholder="Template name (e.g. callback_followup)" placeholderTextColor="#9BA5AE" style={styles.input} />
                  <View style={styles.chipRow}>
                    {(['Utility', 'Support', 'Marketing'] as const).map((cat) => (
                      <Pressable key={cat} onPress={() => setTplCategory(cat)} style={[styles.chip, tplCategory === cat && styles.chipActive]}>
                        <Text style={[styles.chipText, tplCategory === cat && styles.chipTextActive]}>{cat}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
                <TextInput value={tplBody} onChangeText={setTplBody} placeholder="Template body…" placeholderTextColor="#9BA5AE" multiline style={[styles.input, { minHeight: 64 }]} />
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                  <Pressable disabled={!tplName.trim() || !tplBody.trim() || saving} onPress={() => { void handleAddTemplate(); }} style={styles.primaryBtn}>
                    <Text style={styles.primaryBtnText}>Save Template</Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.tableCard}>
                <View style={styles.tableHeaderRow}>
                  <Text style={[styles.th, { flex: 1.2 }]}>Name</Text>
                  <Text style={[styles.th, { flex: 0.8 }]}>Category</Text>
                  <Text style={[styles.th, { flex: 2.2 }]}>Body</Text>
                  <Text style={[styles.th, { flex: 0.7, borderRightWidth: 0 }]}>Actions</Text>
                </View>
                {filteredTemplates.length === 0 ? (
                  <Text style={styles.emptyUsers}>No WhatsApp templates yet</Text>
                ) : (
                  filteredTemplates.map((t, idx) => (
                    <View key={t.id} style={[styles.tr, idx % 2 === 1 && styles.trZebra]}>
                      <Text style={[styles.td, { flex: 1.2, fontWeight: '600' }]}>{t.name}</Text>
                      <Text style={[styles.td, { flex: 0.8 }]}>{t.category}</Text>
                      <Text numberOfLines={2} style={[styles.td, { flex: 2.2 }]}>{t.body}</Text>
                      <View style={[styles.tdAction, { flex: 0.7 }]}>
                        <Pressable onPress={() => { void handleDeleteTemplate(t.id); }} style={styles.dangerBtn}>
                          <Text style={styles.dangerBtnText}>Delete</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </View>
          )}

          {/* ── EMAIL SIGNATURES ── */}
          {section === 'emailSignatures' && (
            <View style={styles.sectionWrap}>
              <Text style={styles.contentTitle}>Email Signatures</Text>
              <View style={styles.formCard}>
                <Text style={styles.formTitle}>Signature for {user?.displayName}</Text>
                <TextInput
                  value={prefs.emailSignature}
                  onChangeText={(val) => setPrefs((p) => ({ ...p, emailSignature: val }))}
                  placeholder="Best regards,\nYour Name\nCall Center Agent"
                  placeholderTextColor="#9BA5AE"
                  multiline
                  style={[styles.input, { minHeight: 110, textAlignVertical: 'top' }]}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                  <Pressable onPress={() => { void handleTogglePref({ emailSignature: prefs.emailSignature }); }} style={styles.primaryBtn}>
                    <Text style={styles.primaryBtnText}>Save Signature</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          )}

          {/* ── APPLICATION / VOICE SETTINGS / VOICE ALERTS ── */}
          {(section === 'application' || section === 'voiceSettings' || section === 'voiceAlerts') && (
            <View style={styles.sectionWrap}>
              <Text style={styles.contentTitle}>
                {section === 'application'
                  ? 'Application Settings'
                  : section === 'voiceSettings'
                  ? 'Voice Settings'
                  : 'Voice Alerts'}
              </Text>
              <View style={styles.prefsCard}>
                {section === 'application' && (
                  <>
                    <Pressable onPress={() => { void handleTogglePref({ desktopNotifications: !prefs.desktopNotifications }); }} style={styles.prefRow}>
                      <View>
                        <Text style={styles.prefTitle}>Desktop Notifications</Text>
                        <Text style={styles.prefSub}>Show popups when new WhatsApp or team messages arrive</Text>
                      </View>
                      <View style={[styles.switchTrack, prefs.desktopNotifications && styles.switchOn]}>
                        <View style={[styles.switchThumb, prefs.desktopNotifications && styles.switchThumbOn]} />
                      </View>
                    </Pressable>
                    <Pressable onPress={() => { void handleTogglePref({ soundAlerts: !prefs.soundAlerts }); }} style={styles.prefRow}>
                      <View>
                        <Text style={styles.prefTitle}>Notification Sound</Text>
                        <Text style={styles.prefSub}>Play an audio chime on incoming chats</Text>
                      </View>
                      <View style={[styles.switchTrack, prefs.soundAlerts && styles.switchOn]}>
                        <View style={[styles.switchThumb, prefs.soundAlerts && styles.switchThumbOn]} />
                      </View>
                    </Pressable>
                  </>
                )}

                {section === 'voiceSettings' && (
                  <>
                    <Pressable onPress={() => { void handleTogglePref({ autoAnswer: !prefs.autoAnswer }); }} style={styles.prefRow}>
                      <View>
                        <Text style={styles.prefTitle}>Auto-Answer Queue Calls</Text>
                        <Text style={styles.prefSub}>Automatically connect incoming queue calls</Text>
                      </View>
                      <View style={[styles.switchTrack, prefs.autoAnswer && styles.switchOn]}>
                        <View style={[styles.switchThumb, prefs.autoAnswer && styles.switchThumbOn]} />
                      </View>
                    </Pressable>
                    <View style={styles.prefRow}>
                      <View>
                        <Text style={styles.prefTitle}>Ringtone</Text>
                        <Text style={styles.prefSub}>Select ringtone for incoming calls</Text>
                      </View>
                      <View style={styles.chipRow}>
                        {['Classic Ring', 'Soft Chime', 'Office Bell'].map((tone) => (
                          <Pressable
                            key={tone}
                            onPress={() => { void handleTogglePref({ ringtone: tone }); }}
                            style={[styles.chip, prefs.ringtone === tone && styles.chipActive]}>
                            <Text style={[styles.chipText, prefs.ringtone === tone && styles.chipTextActive]}>{tone}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  </>
                )}

                {section === 'voiceAlerts' && (
                  <Pressable onPress={() => { void handleTogglePref({ voiceAlertOnQueueWait: !prefs.voiceAlertOnQueueWait }); }} style={styles.prefRow}>
                    <View>
                      <Text style={styles.prefTitle}>Queue Wait Alert</Text>
                      <Text style={styles.prefSub}>Alert me when a caller waits in a joined voice queue</Text>
                    </View>
                    <View style={[styles.switchTrack, prefs.voiceAlertOnQueueWait && styles.switchOn]}>
                      <View style={[styles.switchThumb, prefs.voiceAlertOnQueueWait && styles.switchThumbOn]} />
                    </View>
                  </Pressable>
                )}
              </View>
            </View>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#FFFFFF' },
  shell: { flex: 1, backgroundColor: '#FFFFFF' },
  shellWide: { flexDirection: 'row' },

  /* ── Left Settings Menu ── */
  menuCol: {
    borderBottomWidth: 1,
    borderBottomColor: '#E5E8EC',
    backgroundColor: '#FFFFFF',
    paddingTop: 14,
  },
  menuColWide: {
    width: 235,
    borderBottomWidth: 0,
    borderRightWidth: 1,
    borderRightColor: '#E5E8EC',
  },
  menuHeading: {
    color: '#1F2933',
    fontSize: 16,
    fontWeight: '500',
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  groupBlock: {
    borderTopWidth: 1,
    borderTopColor: '#EBEEF2',
    paddingVertical: 10,
  },
  groupTitle: {
    color: '#1F2933',
    fontSize: 14,
    fontWeight: '500',
    paddingHorizontal: 18,
    paddingVertical: 6,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  navRowActive: { backgroundColor: '#E3E5E8' },
  navRowText: { color: '#4B5560', fontSize: 13.5 },
  navRowTextActive: { color: '#1F2933', fontWeight: '500' },
  externalGlyph: { color: '#6E7780', fontSize: 13 },

  /* ── Right Content ── */
  contentCol: { flexGrow: 1, padding: 22, gap: 16 },
  sectionWrap: { gap: 16 },
  contentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  contentTitle: { color: '#1F2933', fontSize: 18, fontWeight: '500' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  searchPill: {
    width: 190,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#D6DCE2',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
  },
  searchInput: { flex: 1, fontSize: 13, color: GloColors.text, height: 30 },
  refreshIconBtn: { padding: 6 },
  primaryBtn: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: GloColors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '600' },
  dangerBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  dangerBtnText: { color: '#B42318', fontSize: 11.5, fontWeight: '600' },
  toast: { backgroundColor: '#E6F4EA', color: '#155724', padding: 10, borderRadius: 6, fontSize: 12.5 },
  errorBanner: { backgroundColor: '#FEF2F2', color: '#B42318', padding: 10, borderRadius: 6, fontSize: 12.5 },

  /* ── Table Card ── */
  tableCard: {
    borderWidth: 1,
    borderColor: '#E1E6EC',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  tableHeaderRow: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E6EB',
  },
  th: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#2B343B',
    fontSize: 12.5,
    fontWeight: '600',
    borderRightWidth: 1,
    borderRightColor: '#DFE3E8',
  },
  tr: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F3F5',
    backgroundColor: '#FFFFFF',
  },
  trZebra: { backgroundColor: '#F9FAFB' },
  td: { paddingHorizontal: 12, paddingVertical: 8, color: '#2B343B', fontSize: 12.5, minWidth: 0 },
  tdAction: { paddingHorizontal: 12, paddingVertical: 6, alignItems: 'flex-start' },
  emptyUsers: { color: '#5F6973', fontSize: 13, paddingHorizontal: 16, paddingVertical: 16 },

  /* ── Forms & Preferences ── */
  formCard: {
    borderWidth: 1,
    borderColor: '#DCE3EA',
    borderRadius: 8,
    padding: 14,
    backgroundColor: '#F9FBFD',
    gap: 10,
  },
  formTitle: { color: GloColors.blueDark, fontSize: 13.5, fontWeight: '700' },
  formGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  input: {
    flex: 1,
    minWidth: 180,
    minHeight: 38,
    borderWidth: 1,
    borderColor: '#CFD8E2',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    color: GloColors.text,
    fontSize: 13,
  },
  chipRow: { flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: GloColors.border,
    backgroundColor: '#FFFFFF',
  },
  chipActive: { borderColor: GloColors.blue, backgroundColor: GloColors.blueSoft },
  chipText: { color: GloColors.textSecondary, fontSize: 12 },
  chipTextActive: { color: GloColors.blueDark, fontWeight: '600' },

  prefsCard: {
    borderWidth: 1,
    borderColor: '#E1E6EC',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F5',
    flexWrap: 'wrap',
  },
  prefTitle: { color: '#1F2933', fontSize: 14, fontWeight: '600' },
  prefSub: { color: GloColors.textSecondary, fontSize: 12, marginTop: 2 },
  switchTrack: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#CFD8E2',
    padding: 2,
    justifyContent: 'center',
  },
  switchOn: { backgroundColor: GloColors.blue },
  switchThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF', alignSelf: 'flex-start' },
  switchThumbOn: { alignSelf: 'flex-end' },
});
