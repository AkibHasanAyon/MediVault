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

/** 500-900 ramps anchored on each semantic token (600 = the token itself). */
const ramp = {
  danger: { 500: '#D2575C', 600: tokens.danger, 700: '#A3343A', 800: '#842B30', 900: '#6B2327' },
  warning: { 500: '#C98A2E', 600: tokens.warning, 700: '#96631A', 800: '#7A5116', 900: '#634212' },
  success: { 500: '#1F9A6B', 600: tokens.success, 700: '#126E4C', 800: '#0F5A3E', 900: '#0C4A33' },
  info: { 500: '#3B8BC7', 600: tokens.info, 700: '#216394', 800: '#1B5079', 900: '#164063' },
  primary: { 500: '#12919E', 600: tokens.primary, 700: tokens.primaryDark, 800: '#064F57', 900: '#053F46' },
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
        // Semantic ramps: the strong shades (500-900) of each raw family resolve to the design token
        // for its meaning, so existing classes such as text-rose-700 or bg-emerald-600 render in the
        // design palette. Light tints (50-400) keep Tailwind's values for backgrounds and borders.
        rose: { ...defaultColors.rose, ...ramp.danger },
        red: { ...defaultColors.red, ...ramp.danger },
        amber: { ...defaultColors.amber, ...ramp.warning },
        emerald: { ...defaultColors.emerald, ...ramp.success },
        green: { ...defaultColors.green, ...ramp.success },
        sky: { ...defaultColors.sky, ...ramp.info },
        blue: { ...defaultColors.blue, ...ramp.info },
        teal: { ...defaultColors.teal, ...ramp.primary },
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
