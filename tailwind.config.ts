import type { Config } from 'tailwindcss';

/**
 * TABAH! design tokens.
 * 70% premium SaaS analytics, 30% playful gaming.
 * Color tokens mirror the CSS custom properties in src/styles/tokens.css.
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
        // Neutrals — deep charcoal & near-black
        ink: {
          950: '#08080d',
          900: '#0d0d15',
          850: '#12121c',
          800: '#171724',
          700: '#1f1f30',
          600: '#2a2a3f',
          500: '#3a3a55',
          400: '#565677',
          300: '#8b8ba7',
          200: '#b6b6cc',
          100: '#e2e2ee',
          50: '#f4f4fa',
        },
        // Primary — violet / purple accents
        vibe: {
          50: '#f5f3ff',
          100: '#ede9fe',
          200: '#ddd6fe',
          300: '#c4b5fd',
          400: '#a78bfa',
          500: '#8b5cf6',
          600: '#7c3aed',
          700: '#6d28d9',
          800: '#5b21b6',
          900: '#4c1d95',
          950: '#2e1065',
        },
        // Secondary — hot pink for playful/gaming accents
        punch: {
          400: '#f472b6',
          500: '#ec4899',
          600: '#db2777',
        },
        // Feedback
        mint: { 400: '#34d399', 500: '#10b981', 600: '#059669' },
        amber: { 400: '#fbbf24', 500: '#f59e0b' },
        cherry: { 400: '#fb7185', 500: '#f43f5e' },
        sky: { 400: '#38bdf8', 500: '#0ea5e9' },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['Inter', 'system-ui', 'sans-serif'],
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
        card: '0 1px 2px rgba(0,0,0,0.4), 0 4px 16px rgba(0,0,0,0.35)',
        elevated: '0 2px 4px rgba(0,0,0,0.45), 0 12px 32px rgba(0,0,0,0.45)',
        glow: '0 0 24px rgba(124,58,237,0.35)',
        'glow-sm': '0 0 12px rgba(124,58,237,0.3)',
      },
      backgroundImage: {
        'surface-gradient': 'linear-gradient(160deg, rgba(124,58,237,0.08) 0%, rgba(124,58,237,0) 45%)',
        'vibe-gradient': 'linear-gradient(135deg, #7c3aed 0%, #ec4899 100%)',
        'hero-gradient': 'linear-gradient(180deg, #12121c 0%, #0d0d15 100%)',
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
