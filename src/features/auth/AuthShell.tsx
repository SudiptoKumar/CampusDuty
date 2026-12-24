import type { ComponentType, ReactNode } from 'react';
import { Label } from '@/components/ui/label';

export interface AuthBenefit {
  icon: ComponentType<{ className?: string }>;
  label: string;
}

/**
 * Premium v2 auth layout: deep-green dot-pattern hero (top on phone,
 * left panel on desktop) beside a symmetrical, solid-surface form.
 * Presentation only - pages keep their own submit logic.
 */
export function AuthShell({
  heroTitle,
  heroText,
  benefits,
  children,
}: {
  heroTitle: ReactNode;
  heroText?: string;
  benefits: AuthBenefit[];
  children: ReactNode;
}) {
  return (
    <div className="cd-hero min-h-dvh !rounded-none lg:grid lg:grid-cols-[45%_55%]">
      <section className="px-5 pb-8 pt-7 lg:flex lg:min-h-dvh lg:flex-col lg:p-12">
        <div className="mx-auto flex w-full max-w-md items-center gap-3 lg:mx-0 lg:max-w-none">
          <img
            src="/logo.svg"
            width={48}
            height={48}
            alt="Campus Duty"
            className="h-12 w-12 shrink-0 rounded-[22%]"
          />
          <div className="leading-tight">
            <p className="font-display text-xl font-bold">Campus Duty</p>
            <p className="text-sm text-emerald-100/80">Student planner</p>
          </div>
        </div>

        <div className="mx-auto w-full max-w-md lg:mx-0 lg:my-auto lg:max-w-none">
          <h1 className="mt-7 font-display text-4xl font-bold leading-[1.12] lg:mt-0 lg:text-5xl">
            {heroTitle}
          </h1>
          {heroText ? (
            <p className="mt-3 max-w-md text-base leading-relaxed text-emerald-50/85">{heroText}</p>
          ) : null}

          <ul className="mt-10 hidden space-y-3 lg:block">
            {benefits.map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-center gap-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-white/15 bg-white/10">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="font-medium">{label}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <main className="flex justify-center px-5 pb-10 pt-2 lg:items-center lg:p-12">
        <div className="w-full max-w-md rounded-[28px] bg-card p-6 text-card-foreground shadow-xl sm:p-8">{children}</div>
      </main>
    </div>
  );
}

/** Label + leading Lucide icon field, 56px tall to match the preview. */
export function AuthField({
  id,
  label,
  icon: Icon,
  children,
}: {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-sm font-semibold">
        {label}
      </Label>
      <div className="relative">
        <Icon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        {children}
      </div>
    </div>
  );
}

export const authInputClass =
  'h-14 rounded-2xl border-border bg-card pl-12 pr-4 text-base shadow-none focus-visible:border-primary focus-visible:ring-primary/25';
