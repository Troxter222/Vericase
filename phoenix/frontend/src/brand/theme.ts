import tokens from '../../../branding/DESIGN_TOKENS.json';

export type Theme = keyof Pick<typeof tokens.color, 'light' | 'dark'>;
type Color = keyof typeof tokens.color.light;

export function color(name: Color) {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  return tokens.color[theme][name];
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  const root = document.documentElement.style;
  for (const [name, value] of Object.entries(tokens.color[theme])) root.setProperty('--' + name, value);
  root.setProperty('--on-accent', tokens.color['on-accent']);
  root.setProperty('--motion-instant', tokens.motion.instant + 'ms');
  root.setProperty('--motion-panel', tokens.motion.panel + 'ms');
  root.setProperty('--motion-chart', tokens.motion.chart + 'ms');
  root.setProperty('--motion-ease', tokens.motion.ease);
}
