/** @type {import('tailwindcss').Config} */
import defaultColors from 'tailwindcss/colors';

/**
 * Design tokens from Designs/01 Design System.svg ("Color / semantic tokens", type scale, 8 pt layout).
 * Keep these names; components should prefer `medivault-*` tokens and the `text-*` type scale.
 */
const tokens = {
  primary: '#087E8B',
  primaryDark: '#075E68',
  navy: '#16324F',
  background: '#F6F9FB',
  surface: '#FFFFFF',
  text: '#172B3A',
  secondary: '#617486',
  border: '#E2EAF0',
  success: '#16865C',
  warning: '#B7791F',
  danger: '#C53D43',
  info: '#2878B5',
  disabled: '#EDF1F4',
  disabledText: '#7B8B98',
};

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        medivault: {
          ...tokens,
          // Legacy aliases still used by existing components.
          accent: tokens.primaryDark,
          bg: tokens.background,
          card: tokens.surface,
        },
        // Neutral ramp aligned to the design's text / secondary / border / disabled tokens so the
        // existing slate-* classes render in the design palette without touching every component.
        slate: {
          ...defaultColors.slate,
          100: tokens.disabled,
          200: tokens.border,
          400: tokens.disabledText,
          500: tokens.secondary,
          900: tokens.text,
        },
      },
      fontFamily: {
        sans: ['Inter', 'Noto Sans Bengali', 'system-ui', 'sans-serif'],
        bengali: ['Noto Sans Bengali', 'sans-serif'],
      },
      // Type scale (size / line-height / weight) from the design system. Smallest size is 11 px.
      fontSize: {
        display: ['32px', { lineHeight: '1.45', fontWeight: '650' }],
        'page-title': ['24px', { lineHeight: '1.45', fontWeight: '650' }],
        section: ['18px', { lineHeight: '1.45', fontWeight: '600' }],
        'card-title': ['16px', { lineHeight: '1.45', fontWeight: '600' }],
        body: ['14px', { lineHeight: '1.45', fontWeight: '400' }],
        secondary: ['13px', { lineHeight: '1.45', fontWeight: '400' }],
        label: ['12px', { lineHeight: '1.45', fontWeight: '600' }],
        caption: ['11px', { lineHeight: '1.45', fontWeight: '400' }],
        numeric: ['28px', { lineHeight: '1.45', fontWeight: '600' }],
        critical: ['20px', { lineHeight: '1.45', fontWeight: '700' }],
      },
      borderRadius: {
        card: '16px',
      },
      minHeight: {
        touch: '44px',
      },
    },
  },
  plugins: [],
};
