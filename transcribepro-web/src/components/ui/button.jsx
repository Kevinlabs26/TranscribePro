'use client';

import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        // `default` uses the surface token for the bg — it should be readable
        // on a white page but invisible on a colored hero if the caller doesn't
        // override the bg via className. We make it transparent by default so
        // callers always set their own background.
        default: 'bg-transparent text-foreground shadow-sm hover:bg-accent/60',
        destructive: 'bg-destructive text-white shadow-sm hover:bg-destructive/90',
        // outline: NO bg — let the caller decide. A previous version set
        // `bg-background` here, which produced white-on-white buttons when
        // callers passed text-white for use on dark hero backgrounds.
        outline: 'border border-input shadow-sm hover:bg-accent/40 hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80',
        ghost: 'hover:bg-accent/40 hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
        // === Brand CTAs ============================================
        // Encapsulate the recurring "violet → blue → cyan" / "blue → cyan" /
        // "emerald → teal" gradient + colored shadow + btn-magnetic combo.
        // Three sites in the codebase previously repeated this exact pattern
        // across 8+ call sites. Centralizing keeps the brand crisp and makes
        // it trivial to tweak the gradient later. The hover variants keep
        // the same direction but shift one stop lighter.
        brand: 'relative overflow-hidden bg-gradient-to-r from-violet-600 via-violet-500 to-blue-500 hover:from-violet-500 hover:to-blue-400 text-white shadow-lg shadow-violet-500/30 btn-magnetic',
        'brand-blue': 'relative overflow-hidden bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white shadow-lg shadow-blue-500/30 btn-magnetic',
        'brand-emerald': 'relative overflow-hidden bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white shadow-lg shadow-emerald-500/30 btn-magnetic',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-10 rounded-md px-6',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  }
);

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
});
Button.displayName = 'Button';

export { Button, buttonVariants };
