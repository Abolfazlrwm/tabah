import type { Config } from 'tailwindcss';

/**
 * TABAH! design tokens — v2 "warm paper & ink".
 * Natural, earthy palette: warm charcoal surfaces, clay/amber primary,
 * coral accent, sage success. Token NAMES are frozen (components depend on
 * them); only values evolve. Colors mirror src/styles/tokens.css.
 */
export default {
  content: ['./src/**/*.{ts,tsx,html}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Semantic tokens — mirror CSS variables in src/styles/tokens.css
        bg: 'rgb(var(--c-bg) / <alpha-value>)',
        'bg-deep': 'rgb(var(--c-bg-deep) / <alpha-value>)',
        surface: 'rgb(var(--c-surface) / <alpha-value>)',
        'surface-2': 'rgb(var(--c-surface-2) / <alpha-value>)',
        line: 'rgb(var(--c-line) / <alpha-value>)',
        text: 'rgb(var(--c-text) / <alpha-value>)',
        muted: 'rgb(var(--c-muted) / <alpha-value>)',
        primary: 'rgb(var(--c-primary) / <alpha-value>)',
        'primary-soft': 'rgb(var(--c-primary-soft) / <alpha-value>)',
        accent: 'rgb(var(--c-accent) / <alpha-value>)',
        success: 'rgb(var(--c-success) / <alpha-value>)',
        warning: 'rgb(var(--c-warning) / <alpha-value>)',
        danger: 'rgb(var(--c-danger) / <alpha-value>)',
        'on-primary': 'rgb(var(--c-on-primary) / <alpha-value>)',
        'on-accent': 'rgb(var(--c-on-accent) / <alpha-value>)',
        // Neutrals — warm charcoal with a brown undertone (was blue-cast slate)
        ink: {
          950: '#0d0c0a',
          900: '#141210',
          850: '#191613',
          800: '#1e1b17',
          700: '#292520',
          600: '#3a352c',
          500: '#554e42',
          400: '#7a6e60',
          300: '#9e9486',
          200: '#c9c0b2',
          100: '#e5dfd3',
          50: '#ede7dd',
        },
        // Primary — lamp-lit amber / clay
        vibe: {
          50: '#faf3ea',
          100: '#f3e5d0',
          200: '#e8cba4',
          300: '#e2b271',
          400: '#eab677',
          500: '#d98c42',
          600: '#c46d22',
          700: '#a2571c',
          800: '#84461a',
          900: '#6b3a19',
          950: '#3d2210',
        },
        // Secondary — terracotta coral (sunset, not neon pink)
        punch: {
          400: '#e8907a',
          500: '#df7a56',
          600: '#c15836',
        },
        // Feedback — sage, honey, brick
        mint: { 400: '#a7c48f', 500: '#8fb573', 600: '#6e9455' },
        amber: { 400: '#e8c466', 500: '#dfb64f' },
        cherry: { 400: '#dd7a6d', 500: '#c9564a' },
        sky: { 400: '#8ab0cc', 500: '#6a8ea8' },
      },
      fontFamily: {
        // Vazirmatn covers only Arabic-script code points (see global.css), so
        // listing it first styles Persian without touching Latin text.
        sans: ['Vazirmatn', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['Vazirmatn', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      fontSize: {
        // Typography scale (rem-based, consistent hierarchy)
        '2xs': ['0.6875rem', { lineHeight: '1rem', letterSpacing: '0.02em' }],
        micro: ['0.75rem', { lineHeight: '1.125rem' }],
        body: ['0.875rem', { lineHeight: '1.375rem' }],
        neck: ['1rem', { lineHeight: '1.5rem' }],
        head: ['1.25rem', { lineHeight: '1.75rem' }],
        title: ['1.5rem', { lineHeight: '2rem' }],
        hero: ['2.25rem', { lineHeight: '2.75rem', letterSpacing: '-0.02em' }],
      },
      borderRadius: {
        card: '1rem',
        tile: '0.75rem',
        pill: '9999px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(12,8,4,0.4), 0 4px 16px rgba(12,8,4,0.35), inset 0 1px 0 rgba(255,255,255,0.04)',
        elevated: '0 2px 4px rgba(12,8,4,0.45), 0 12px 32px rgba(12,8,4,0.45), inset 0 1px 0 rgba(255,255,255,0.05)',
        glow: '0 0 24px rgba(217,140,66,0.28)',
        'glow-sm': '0 0 12px rgba(217,140,66,0.24)',
        lift: '0 2px 6px rgba(12,8,4,0.2), 0 10px 24px rgba(12,8,4,0.26)',
      },
      backgroundImage: {
        'surface-gradient': 'linear-gradient(160deg, rgba(217,140,66,0.07) 0%, rgba(217,140,66,0) 45%)',
        'vibe-gradient': 'linear-gradient(135deg, #d98c42 0%, #df7a56 100%)',
        'hero-gradient': 'linear-gradient(180deg, #191613 0%, #141210 100%)',
      },
      transitionDuration: {
        fast: '120ms',
        base: '180ms',
        slow: '320ms',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        'pop-in': { '0%': { opacity: '0', transform: 'scale(0.92)' }, '70%': { transform: 'scale(1.02)' }, '100%': { opacity: '1', transform: 'scale(1)' } },
        'bounce-soft': {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
        'shimmer': { from: { backgroundPosition: '200% 0' }, to: { backgroundPosition: '-200% 0' } },
        'confetti-fall': {
          '0%': { transform: 'translateY(-10%) rotate(0deg)', opacity: '1' },
          '100%': { transform: 'translateY(320%) rotate(220deg)', opacity: '0' },
        },
        'blink-eyes': {
          '0%, 92%, 100%': { transform: 'scaleY(1)' },
          '95%': { transform: 'scaleY(0.08)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 180ms ease-out both',
        'pop-in': 'pop-in 220ms ease-out both',
        'bounce-soft': 'bounce-soft 2.4s ease-in-out infinite',
        shimmer: 'shimmer 1.6s linear infinite',
        'confetti-fall': 'confetti-fall 1.1s ease-in forwards',
        'blink-eyes': 'blink-eyes 4.2s ease-in-out infinite',
      },
    },
  },
  plugins: [],
} satisfies Config;
