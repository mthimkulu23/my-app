import { createElement } from 'react';
import { View } from 'react-native';

export function GoogleGIcon({ size = 20 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {createElement(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          style: { display: 'block', flexShrink: 0 },
        },
        createElement('path', {
          fill: '#4285F4',
          d: 'M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z',
        }),
        createElement('path', {
          fill: '#34A853',
          d: 'M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.04 21.14 7.21 24 12 24Z',
        }),
        createElement('path', {
          fill: '#FBBC05',
          d: 'M5.03 14.02c-.25-.73-.39-1.51-.39-2.32s.14-1.59.39-2.32V6.24H1.03A11.96 11.96 0 0 0 0 11.7c0 1.93.46 3.76 1.03 5.46l4-3.14Z',
        }),
        createElement('path', {
          fill: '#EA4335',
          d: 'M12 4.65c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.09 15.3 0 12 0 7.21 0 3.04 2.86 1.03 7.04l4 3.14C6.01 7.24 8.76 4.65 12 4.65Z',
        })
      )}
    </View>
  );
}
