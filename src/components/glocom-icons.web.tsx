import { createElement } from 'react';
import { View } from 'react-native';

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

function renderPaths(name: GloIconName, color: string, accentColor: string, filled?: boolean) {
  switch (name) {
    case 'phone':
      // Classic desk phone / handset silhouette matching gloCOM toolbar
      return [
        createElement('rect', {
          key: 'r',
          x: 3,
          y: 4,
          width: 18,
          height: 16,
          rx: 2,
          stroke: color,
          strokeWidth: 1.7,
          fill: filled ? color : 'none',
        }),
        createElement('path', {
          key: 'p1',
          d: 'M7 8v8',
          stroke: filled ? '#0082C8' : color,
          strokeWidth: 2,
          strokeLinecap: 'round',
        }),
        createElement('circle', { key: 'c1', cx: 12, cy: 9, r: 0.9, fill: filled ? '#0082C8' : color }),
        createElement('circle', { key: 'c2', cx: 15, cy: 9, r: 0.9, fill: filled ? '#0082C8' : color }),
        createElement('circle', { key: 'c3', cx: 18, cy: 9, r: 0.9, fill: filled ? '#0082C8' : color }),
        createElement('circle', { key: 'c4', cx: 12, cy: 12.5, r: 0.9, fill: filled ? '#0082C8' : color }),
        createElement('circle', { key: 'c5', cx: 15, cy: 12.5, r: 0.9, fill: filled ? '#0082C8' : color }),
        createElement('circle', { key: 'c6', cx: 18, cy: 12.5, r: 0.9, fill: filled ? '#0082C8' : color }),
        createElement('circle', { key: 'c7', cx: 12, cy: 16, r: 0.9, fill: filled ? '#0082C8' : color }),
        createElement('circle', { key: 'c8', cx: 15, cy: 16, r: 0.9, fill: filled ? '#0082C8' : color }),
        createElement('circle', { key: 'c9', cx: 18, cy: 16, r: 0.9, fill: filled ? '#0082C8' : color }),
      ];

    case 'phoneHandset':
      return [
        createElement('path', {
          key: 'p',
          d: 'M6.6 10.8a15.4 15.4 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1L6.6 10.8Z',
          stroke: color,
          strokeWidth: 1.7,
          fill: filled ? color : 'none',
          strokeLinejoin: 'round',
        }),
      ];

    case 'deskPhone':
      // Matching Screenshot 1 right-side blue desk phone with subtle amber bar
      return [
        createElement('rect', {
          key: 'body',
          x: 2.5,
          y: 4,
          width: 19,
          height: 16,
          rx: 2,
          stroke: color,
          strokeWidth: 1.4,
          fill: '#FFFFFF',
        }),
        createElement('rect', {
          key: 'handset',
          x: 5,
          y: 2.5,
          width: 4.5,
          height: 19,
          rx: 1.4,
          fill: accentColor,
          stroke: color,
          strokeWidth: 1.1,
        }),
        createElement('rect', {
          key: 'scr',
          x: 11.5,
          y: 6.5,
          width: 7.5,
          height: 3.5,
          rx: 0.6,
          fill: '#DCEBFF',
          stroke: color,
          strokeWidth: 0.8,
        }),
        createElement('path', {
          key: 'keys',
          d: 'M12 13h1.5M14.8 13h1.5M17.5 13H19M12 16h1.5M14.8 16h1.5M17.5 16H19',
          stroke: color,
          strokeWidth: 1.3,
          strokeLinecap: 'round',
        }),
      ];

    case 'conference':
    case 'conversations':
      return [
        createElement('circle', { key: 'c1', cx: 12, cy: 8.5, r: 2.6, stroke: color, strokeWidth: 1.6, fill: filled ? color : 'none' }),
        createElement('circle', { key: 'c2', cx: 6.5, cy: 10.5, r: 2, stroke: color, strokeWidth: 1.5, fill: filled ? color : 'none' }),
        createElement('circle', { key: 'c3', cx: 17.5, cy: 10.5, r: 2, stroke: color, strokeWidth: 1.5, fill: filled ? color : 'none' }),
        createElement('path', {
          key: 'p1',
          d: 'M7.2 18.5c0-2.7 2.2-4.6 4.8-4.6s4.8 1.9 4.8 4.6',
          stroke: color,
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          fill: filled ? color : 'none',
        }),
        createElement('path', {
          key: 'p2',
          d: 'M3 18.2c0-2 1.4-3.4 3.4-3.4M21 18.2c0-2-1.4-3.4-3.4-3.4',
          stroke: color,
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          fill: 'none',
        }),
      ];

    case 'meeting':
      return [
        createElement('rect', { key: 'r', x: 3, y: 5, width: 18, height: 12.5, rx: 2, stroke: color, strokeWidth: 1.6, fill: 'none' }),
        createElement('circle', { key: 'c', cx: 10, cy: 10.2, r: 1.8, stroke: color, strokeWidth: 1.4, fill: 'none' }),
        createElement('path', { key: 'p1', d: 'M6.8 15c.4-1.8 1.7-2.8 3.2-2.8s2.8 1 3.2 2.8', stroke: color, strokeWidth: 1.4, strokeLinecap: 'round', fill: 'none' }),
        createElement('path', { key: 'p2', d: 'M15 9.5h3M15 12.5h3M8.5 20.5h7', stroke: color, strokeWidth: 1.5, strokeLinecap: 'round' }),
      ];

    case 'chat':
      return [
        createElement('path', {
          key: 'p',
          d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9A1.5 1.5 0 0 1 18.5 16H10l-4.5 3.5V16H5.5A1.5 1.5 0 0 1 4 14.5v-9Z',
          stroke: color,
          strokeWidth: 1.6,
          fill: filled ? color : 'none',
          strokeLinejoin: 'round',
        }),
        createElement('path', {
          key: 'lines',
          d: 'M8 8.7h8M8 12h5.5',
          stroke: filled ? '#0082C8' : color,
          strokeWidth: 1.4,
          strokeLinecap: 'round',
        }),
      ];

    case 'voicemail':
      return [
        createElement('circle', { key: 'c1', cx: 7, cy: 12, r: 3.4, stroke: color, strokeWidth: 1.6, fill: 'none' }),
        createElement('circle', { key: 'c2', cx: 17, cy: 12, r: 3.4, stroke: color, strokeWidth: 1.6, fill: 'none' }),
        createElement('path', { key: 'l', d: 'M7 15.4h10', stroke: color, strokeWidth: 1.6, strokeLinecap: 'round' }),
      ];

    case 'agentPanel':
      return [
        createElement('path', {
          key: 'band',
          d: 'M5 13v-1.5a7 7 0 0 1 14 0V13',
          stroke: color,
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          fill: 'none',
        }),
        createElement('rect', { key: 'l', x: 3.5, y: 12, width: 3.2, height: 5.5, rx: 1.2, fill: color }),
        createElement('rect', { key: 'r', x: 17.3, y: 12, width: 3.2, height: 5.5, rx: 1.2, fill: color }),
        createElement('path', {
          key: 'mic',
          d: 'M18.8 17.2v1.2a2.2 2.2 0 0 1-2.2 2.2h-2.8',
          stroke: color,
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          fill: 'none',
        }),
        createElement('circle', { key: 'md', cx: 12.6, cy: 20.6, r: 1.1, fill: color }),
      ];

    case 'email':
      return [
        createElement('rect', { key: 'r', x: 3.5, y: 5.5, width: 17, height: 13, rx: 1.8, stroke: color, strokeWidth: 1.6, fill: filled ? color : 'none' }),
        createElement('path', {
          key: 'p',
          d: 'M4.5 6.8 12 12.7l7.5-5.9',
          stroke: filled ? '#0082C8' : color,
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          fill: 'none',
        }),
      ];

    case 'dashboard':
      return [
        createElement('rect', { key: 'r', x: 3.5, y: 4.5, width: 17, height: 15, rx: 1.8, stroke: color, strokeWidth: 1.6, fill: filled ? color : 'none' }),
        createElement('path', {
          key: 'p',
          d: 'M6.8 15.2 10 11.4l2.9 2.4 4.3-4.8',
          stroke: filled ? '#0082C8' : color,
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          fill: 'none',
        }),
      ];

    case 'contacts':
      return [
        createElement('rect', { key: 'r', x: 4, y: 3.5, width: 16, height: 17, rx: 2, stroke: color, strokeWidth: 1.6, fill: filled ? color : 'none' }),
        createElement('circle', { key: 'c', cx: 12, cy: 10, r: 2.5, stroke: filled ? '#0082C8' : color, strokeWidth: 1.5, fill: 'none' }),
        createElement('path', {
          key: 'p',
          d: 'M7.8 17c.5-2.2 2.2-3.4 4.2-3.4s3.7 1.2 4.2 3.4',
          stroke: filled ? '#0082C8' : color,
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          fill: 'none',
        }),
      ];

    case 'settings':
      return [
        createElement('circle', { key: 'c', cx: 12, cy: 12, r: 3.1, stroke: color, strokeWidth: 1.7, fill: 'none' }),
        createElement('path', {
          key: 'p',
          d: 'M12 2.8v2.1M12 19.1v2.1M4.9 5.5l1.5 1.5M17.6 17l1.5 1.5M2.8 12h2.1M19.1 12h2.1M4.9 18.5l1.5-1.5M17.6 7l1.5-1.5',
          stroke: color,
          strokeWidth: 2,
          strokeLinecap: 'round',
        }),
        createElement('circle', { key: 'ring', cx: 12, cy: 12, r: 7.2, stroke: color, strokeWidth: 1.5, fill: 'none', strokeDasharray: '2.5 2.5' }),
      ];

    case 'help':
      return [
        createElement('circle', { key: 'c', cx: 12, cy: 12, r: 9, stroke: color, strokeWidth: 1.6, fill: 'none' }),
        createElement('path', {
          key: 'p',
          d: 'M9.4 9.5a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2.1-2.6 3.7',
          stroke: color,
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          fill: 'none',
        }),
        createElement('circle', { key: 'd', cx: 12, cy: 17, r: 0.9, fill: color }),
      ];

    case 'signOut':
      return [
        createElement('path', {
          key: 'frame',
          d: 'M14 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h8',
          stroke: color,
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          fill: 'none',
        }),
        createElement('path', {
          key: 'arrow',
          d: 'M10 12h9.5M16.5 8.5 20 12l-3.5 3.5',
          stroke: color,
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          fill: 'none',
        }),
      ];

    case 'search':
      return [
        createElement('circle', { key: 'c', cx: 10.8, cy: 10.8, r: 6.5, stroke: color, strokeWidth: 2, fill: 'none' }),
        createElement('path', { key: 'l', d: 'M15.8 15.8 20.5 20.5', stroke: color, strokeWidth: 2.2, strokeLinecap: 'round' }),
      ];

    case 'chevronDown':
      return [
        createElement('path', {
          key: 'p',
          d: 'm6.5 9.5 5.5 5.5 5.5-5.5',
          stroke: color,
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          fill: 'none',
        }),
      ];

    case 'chevronUp':
      return [
        createElement('path', {
          key: 'p',
          d: 'm6.5 14.5 5.5-5.5 5.5 5.5',
          stroke: color,
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          fill: 'none',
        }),
      ];

    case 'moreVertical':
      return [
        createElement('circle', { key: 'c1', cx: 12, cy: 6, r: 1.6, stroke: color, strokeWidth: 1.4, fill: 'none' }),
        createElement('circle', { key: 'c2', cx: 12, cy: 12, r: 1.6, stroke: color, strokeWidth: 1.4, fill: 'none' }),
        createElement('circle', { key: 'c3', cx: 12, cy: 18, r: 1.6, stroke: color, strokeWidth: 1.4, fill: 'none' }),
      ];

    case 'refresh':
      return [
        createElement('path', {
          key: 'a1',
          d: 'M20 12a8 8 0 0 0-13.6-5.7L4 8.5',
          stroke: color,
          strokeWidth: 1.9,
          strokeLinecap: 'round',
          fill: 'none',
        }),
        createElement('path', { key: 'h1', d: 'M4 4.5v4h4', stroke: color, strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' }),
        createElement('path', {
          key: 'a2',
          d: 'M4 12a8 8 0 0 0 13.6 5.7l2.4-2.2',
          stroke: color,
          strokeWidth: 1.9,
          strokeLinecap: 'round',
          fill: 'none',
        }),
        createElement('path', { key: 'h2', d: 'M20 19.5v-4h-4', stroke: color, strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' }),
      ];

    case 'userSilhouette':
      return [
        createElement('circle', { key: 'h', cx: 12, cy: 8.5, r: 4.3, fill: color }),
        createElement('path', {
          key: 'b',
          d: 'M3.5 21.2c.6-4.5 4.2-7.1 8.5-7.1s7.9 2.6 8.5 7.1H3.5Z',
          fill: color,
        }),
      ];

    case 'shield':
      return [
        createElement('path', {
          key: 's',
          d: 'M12 3 4.5 6.2v5.4c0 4.8 3.2 8.4 7.5 9.6 4.3-1.2 7.5-4.8 7.5-9.6V6.2L12 3Z',
          stroke: color,
          strokeWidth: 1.7,
          strokeLinejoin: 'round',
          fill: filled ? color : 'none',
        }),
        createElement('path', {
          key: 'chk',
          d: 'm8.8 12.1 2.2 2.2 4.4-4.5',
          stroke: filled ? '#0082C8' : color,
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          fill: 'none',
        }),
      ];
  }
}

export function GloIcon({ name, size = 20, color = '#FFFFFF', accentColor = '#F2A922', filled }: GloIconProps) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {createElement(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          style: { display: 'block', flexShrink: 0 },
        },
        ...renderPaths(name, color, accentColor, filled)
      )}
    </View>
  );
}
