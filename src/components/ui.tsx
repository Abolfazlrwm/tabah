/**
 * TABAH! — core UI kit.
 * Small, composable primitives shared by popup + dashboard. Tokens come from
 * tailwind.config.ts / tokens.css; no hardcoded hex values here.
 */

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { isRtl, t } from '../i18n';
import { durationParts } from '../i18n/format';
import { domainDisplayName, domainColor, faviconUrl } from '../core/urls';

// ---------------------------------------------------------------------------
// Brand + typographic helpers
// ---------------------------------------------------------------------------

/**
 * The wordmark. Always left-to-right and isolated: inside right-to-left text
 * the bidi algorithm would otherwise move the "!" in front ("!TABAH").
 */
export function Brand({ className = '' }: { className?: string }) {
  return (
    <span dir="ltr" translate="no" className={`font-extrabold tracking-tight ${className}`}>
      TABAH<span className="text-gradient">!</span>
    </span>
  );
}

/**
 * A duration with the numbers emphasized and the units set small —
 * "6h 43m", «۶ ساعت ۴۳ دقیقه». Keeps hero numbers on one line in either
 * language and still reads naturally to screen readers.
 */
export function Duration({ ms }: { ms: number }) {
  return (
    <>
      {durationParts(ms).map((part, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          {part.value}
          <span className="text-[0.6em] font-semibold text-muted">{part.unit}</span>
        </Fragment>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------

export function Card({
  children,
  className = '',
  glass = false,
  padding = 'p-4',
}: {
  children: ReactNode;
  className?: string;
  glass?: boolean;
  padding?: string;
}) {
  return (
    <div
      className={`rounded-card border border-line/15 bg-surface ${glass ? 'surface-glass' : ''} shadow-card ${padding} ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionTitle({
  title,
  hint,
  right,
}: {
  title: string;
  hint?: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <div>
        <h2 className="text-head font-semibold tracking-tight">{title}</h2>
        {hint && <p className="text-2xs text-muted mt-0.5">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------

export function Button({
  children,
  onClick,
  variant = 'primary',
  size = 'md',
  disabled = false,
  className = '',
  title,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'ghost' | 'danger' | 'accent' | 'soft';
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  className?: string;
  title?: string;
  type?: 'button' | 'submit';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-tile font-medium transition-all duration-fast active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-50 disabled:cursor-not-allowed';
  const sizes = {
    sm: 'px-2.5 py-1.5 text-2xs',
    md: 'px-3.5 py-2 text-micro',
    lg: 'px-5 py-2.5 text-body',
  };
  const variants = {
    primary:
      'bg-primary text-on-primary shadow-glow-sm hover:bg-primary/90 hover:shadow-glow hover:-translate-y-px',
    accent: 'bg-accent text-on-accent hover:bg-accent/90 hover:-translate-y-px',
    danger: 'bg-danger/15 text-danger border border-danger/40 hover:bg-danger/25',
    ghost: 'text-muted hover:text-text hover:bg-surface-2',
    soft: 'bg-primary/15 text-primary-soft border border-primary/30 hover:bg-primary/25 hover:-translate-y-px',
  };
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Stat tile
// ---------------------------------------------------------------------------

export function StatTile({
  icon,
  label,
  value,
  delta,
  deltaTone = 'neutral',
  className = '',
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  delta?: string;
  deltaTone?: 'positive' | 'negative' | 'neutral';
  className?: string;
}) {
  const tone =
    deltaTone === 'positive'
      ? ' text-success'
      : deltaTone === 'negative'
        ? ' text-danger'
        : ' text-muted';
  return (
    <div
      className={`rounded-tile border border-line/15 bg-surface-2/60 p-3.5 transition-all duration-fast hover:-translate-y-0.5 hover:border-line/30 hover:shadow-card ${className}`}
    >
      <div className="flex items-center gap-1.5 text-muted">
        <span className="[&>svg]:h-3.5 [&>svg]:w-3.5">{icon}</span>
        <span className="text-2xs font-medium uppercase tracking-wider">{label}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
        <span className="text-title font-semibold tabular-nums tracking-tight">{value}</span>
        {delta && <span className={`text-2xs font-medium ${tone}`}>{delta}</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Progress bar
// ---------------------------------------------------------------------------

export function ProgressBar({
  value,
  color,
  className = '',
  height = 'h-1.5',
  animated = true,
}: {
  /** 0..1 (values outside are clamped). */
  value: number;
  color?: string;
  className?: string;
  height?: string;
  animated?: boolean;
}) {
  const pct = Math.min(100, Math.max(0, value * 100));
  return (
    <div className={`${height} w-full overflow-hidden rounded-pill bg-surface-2 ${className}`}>
      <div
        className={`h-full rounded-pill ${animated ? 'transition-all duration-slow' : ''}`}
        style={{
          width: `${pct}%`,
          // The gradient runs from where the bar starts: the left edge, or the
          // right edge in right-to-left languages.
          background:
            color ??
            `linear-gradient(${isRtl() ? 270 : 90}deg, rgb(var(--c-primary)), rgb(var(--c-accent)))`,
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toggle
// ---------------------------------------------------------------------------

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex items-center justify-between gap-4 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}
    >
      <span className="min-w-0">
        <span className="block text-micro font-medium">{label}</span>
        {description && <span className="mt-0.5 block text-2xs text-muted">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-pill transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
          checked ? 'bg-primary' : 'bg-surface-2 border border-line/40'
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-fast ${
            checked ? 'start-[22px]' : 'start-0.5'
          } ${checked ? 'bg-surface' : 'bg-surface border border-line/40'}`}
        />
      </button>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Chip
// ---------------------------------------------------------------------------

export function Chip({
  children,
  onClick,
  onRemove,
  tone = 'default',
  className = '',
}: {
  children: ReactNode;
  onClick?: () => void;
  onRemove?: () => void;
  tone?: 'default' | 'primary' | 'danger' | 'success';
  className?: string;
}) {
  const tones = {
    default: 'bg-surface-2 text-muted border-line/25',
    primary: 'bg-primary/15 text-primary-soft border-primary/30',
    danger: 'bg-danger/10 text-danger border-danger/30',
    success: 'bg-success/10 text-success border-success/30',
  };
  return (
    <span
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-pill border px-2.5 py-1 text-2xs font-medium ${tones[tone]} ${
        onClick ? 'cursor-pointer hover:brightness-110' : ''
      } ${className}`}
    >
      {children}
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="ms-0.5 rounded-full p-0.5 hover:bg-surface hover:text-text"
          aria-label={t('common.remove')}
        >
          <X size={11} />
        </button>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Empty / loading / error states
// ---------------------------------------------------------------------------

export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon: ReactNode;
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="animate-fade-in flex flex-col items-center justify-center rounded-card border border-dashed border-line/30 bg-surface-2/40 px-6 py-10 text-center">
      <div className="mb-3 opacity-70 [&>svg]:h-8 [&>svg]:w-8">{icon}</div>
      <h3 className="text-neck font-semibold">{title}</h3>
      <p className="text-micro text-muted mt-1 max-w-sm">{message}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Spinner({ size = 20, className = '' }: { size?: number; className?: string }) {
  return (
    <span
      className={`inline-block animate-spin rounded-full border-2 border-primary/25 border-t-primary ${className}`}
      style={{ width: size, height: size }}
      role="status"
      aria-label={t('common.loading')}
    />
  );
}

export function LoadingPanel({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-card border border-line/15 bg-surface px-6 py-12">
      <Spinner size={26} />
      <p className="text-2xs text-muted">{label ?? t('common.crunching')}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tabs (segmented control)
// ---------------------------------------------------------------------------

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
  label,
  className = '',
}: {
  tabs: { id: T; label: string; icon?: ReactNode }[];
  active: T;
  onChange: (id: T) => void;
  /** Names the group for assistive technology ("Period", "Sections"). */
  label: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`inline-flex items-center gap-1 rounded-pill border border-line/20 bg-surface-2/70 p-1 ${className}`}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-pressed={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={`inline-flex items-center gap-1.5 rounded-pill px-3 py-1.5 text-2xs font-medium transition-all duration-fast ${
            active === tab.id
              ? 'bg-primary text-on-primary shadow-glow-sm'
              : 'text-muted hover:bg-surface hover:text-text'
          }`}
        >
          {tab.icon && <span className="[&>svg]:h-3.5 [&>svg]:w-3.5">{tab.icon}</span>}
          {tab.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Confirm dialog
// ---------------------------------------------------------------------------

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      ref={ref}
    >
      <div className="animate-pop-in w-full max-w-sm rounded-card border border-line/25 bg-surface p-5 shadow-elevated">
        <h3 className="text-neck font-semibold">{title}</h3>
        <p className="text-micro text-muted mt-2 whitespace-pre-line">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {confirmLabel ?? t('common.confirm')}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Favicon with letter-avatar fallback
// ---------------------------------------------------------------------------

export function DomainFavicon({ domain, size = 28 }: { domain: string; size?: number }) {
  const url = faviconUrl(domain, size * 2);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const fallbackColor = domainColor(domain);
  // First character, not first UTF-16 unit: names in other scripts may start
  // outside the Basic Multilingual Plane.
  const letter = (Array.from(domainDisplayName(domain))[0] ?? '?').toUpperCase();
  if (!url || failedUrl === url) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-tile font-bold text-white"
        style={{ width: size, height: size, fontSize: size * 0.5, background: fallbackColor }}
        aria-hidden
      >
        {letter}
      </span>
    );
  }
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-tile border border-line/20 bg-surface-2"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <img
        src={url}
        alt=""
        width={size}
        height={size}
        className="h-full w-full object-contain"
        // Missing favicon → the letter avatar, rendered by React (no HTML
        // built from data, so nothing here can ever become markup).
        onError={() => setFailedUrl(url)}
      />
    </span>
  );
}
