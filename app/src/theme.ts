export const colors = {
  bg: '#0E0F13',
  surface: '#171921',
  surfaceHigh: '#20232E',
  border: '#2A2D3A',
  text: '#F4F5F7',
  muted: '#9097A8',
  accent: '#34D399',
  onAccent: '#04130C',
  danger: '#F87171',
  warn: '#FBBF24',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;

/** The widest a screen's content gets. Phones never reach it; on DeX, a tablet or a big window
 *  the content stays a comfortable column in the middle instead of stretching edge to edge. */
export const MAX_CONTENT = 720;
export const centered = { width: '100%', maxWidth: MAX_CONTENT, alignSelf: 'center' } as const;
