import { Text, View } from 'react-native';

export type GloIconName =
  | 'phone'
  | 'conference'
  | 'meeting'
  | 'chat'
  | 'voicemail'
  | 'agentPanel'
  | 'email'
  | 'dashboard'
  | 'conversations'
  | 'contacts'
  | 'settings'
  | 'help'
  | 'signOut'
  | 'search'
  | 'chevronDown'
  | 'chevronUp'
  | 'moreVertical'
  | 'deskPhone'
  | 'refresh'
  | 'userSilhouette'
  | 'phoneHandset'
  | 'shield';

type GloIconProps = {
  name: GloIconName;
  size?: number;
  color?: string;
  accentColor?: string;
  filled?: boolean;
};

const GLYPHS: Record<GloIconName, string> = {
  phone: '☎',
  conference: '👥',
  meeting: '▣',
  chat: '💬',
  voicemail: 'oo',
  agentPanel: '🎧',
  email: '✉',
  dashboard: '◩',
  conversations: '👥',
  contacts: '👤',
  settings: '⚙',
  help: '?',
  signOut: '↪',
  search: '⌕',
  chevronDown: '⌄',
  chevronUp: '⌃',
  moreVertical: '⋮',
  deskPhone: '☎',
  refresh: '↻',
  userSilhouette: '●',
  phoneHandset: '☎',
  shield: '🛡',
};

export function GloIcon({ name, size = 20, color = '#FFFFFF' }: GloIconProps) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: Math.max(12, Math.round(size * 0.78)), color, lineHeight: size, includeFontPadding: false }}>
        {GLYPHS[name]}
      </Text>
    </View>
  );
}
