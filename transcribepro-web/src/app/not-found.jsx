// Root-level 404. Next.js's static export uses this when a route
// doesn't match any locale. We render a vivid branded 404 in inline styles
// (no Tailwind, no client components) so it works under any static host
// even when /assets is not reachable.
//
// (Next.js 16's static export does not support server-side `redirect()`
// in not-found.jsx, so we render an in-place message instead.)
import Link from 'next/link';
import { Home, Download, MonitorPlay, ArrowRight, Sparkles } from 'lucide-react';

const inlineStyles = {
  page: { fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif', margin: 0, padding: 0, background: '#0a0a0a', color: '#fafafa', minHeight: '100vh' },
  bgGradient: { position: 'absolute', inset: 0, zIndex: 0, background: 'radial-gradient(ellipse 80% 50% at 50% 0%, rgba(124, 58, 237, 0.35), transparent 60%), radial-gradient(ellipse 60% 40% at 80% 60%, rgba(59, 130, 246, 0.25), transparent 60%), radial-gradient(ellipse 60% 40% at 20% 80%, rgba(34, 211, 238, 0.18), transparent 60%)' },
  bgGrid: { position: 'absolute', inset: 0, zIndex: 0, opacity: 0.18, backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.5) 1px, transparent 1px)', backgroundSize: '24px 24px' },
  content: { position: 'relative', zIndex: 1, maxWidth: '52rem', margin: '0 auto', padding: '6rem 1.5rem 3rem', textAlign: 'center' },
  eyebrow: { display: 'inline-flex', alignItems: 'center', gap: '0.375rem', padding: '0.375rem 0.75rem', borderRadius: '9999px', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', color: '#c4b5fd', fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '1.5rem' },
  big: { position: 'relative', display: 'inline-block', marginBottom: '1rem' },
  four: { position: 'relative', fontSize: 'clamp(8rem, 22vw, 12rem)', fontWeight: 800, lineHeight: 0.9, letterSpacing: '-0.05em', background: 'linear-gradient(135deg, #8b5cf6, #3b82f6, #06b6d4)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' },
  fourGlow: { position: 'absolute', inset: 0, fontSize: 'clamp(8rem, 22vw, 12rem)', fontWeight: 800, lineHeight: 0.9, letterSpacing: '-0.05em', background: 'linear-gradient(135deg, #8b5cf6, #3b82f6, #06b6d4)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text', filter: 'blur(40px)', opacity: 0.35 },
  h1: { fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 700, marginBottom: '0.75rem' },
  p: { fontSize: '1rem', color: '#a1a1aa', marginBottom: '0.5rem', lineHeight: 1.6 },
  pSub: { fontSize: '0.875rem', color: '#71717a', marginBottom: '2rem' },
  ctas: { display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap', marginBottom: '3rem' },
  ctaPrimary: { background: 'linear-gradient(135deg, #7c3aed, #3b82f6)', color: 'white', padding: '0.75rem 1.5rem', borderRadius: '0.75rem', fontWeight: 600, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', boxShadow: '0 10px 30px -10px rgba(124, 58, 237, 0.5)' },
  ctaSecondary: { background: 'linear-gradient(135deg, #3b82f6, #06b6d4)', color: 'white', padding: '0.75rem 1.5rem', borderRadius: '0.75rem', fontWeight: 600, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', boxShadow: '0 10px 30px -10px rgba(59, 130, 246, 0.5)' },
  ctaGhost: { background: 'transparent', color: '#fafafa', border: '1px solid #3f3f46', padding: '0.75rem 1.5rem', borderRadius: '0.75rem', fontWeight: 500, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' },
  shortcuts: { position: 'relative', zIndex: 1, maxWidth: '40rem', margin: '0 auto', padding: '0 1.5rem 4rem' },
  card: { background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '1rem', padding: '1.25rem', backdropFilter: 'blur(12px)' },
  shortcutsLabel: { fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.1em', color: '#a1a1aa', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' },
  shortcutsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.5rem' },
  shortcut: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.625rem 0.875rem', borderRadius: '0.625rem', border: '1px solid rgba(255,255,255,0.08)', color: '#fafafa', textDecoration: 'none', fontSize: '0.875rem', fontWeight: 500 }
};

export default function NotFound() {
  return (
    <html lang="en">
      <body style={inlineStyles.page}>
        <div style={inlineStyles.bgGradient} />
        <div style={inlineStyles.bgGrid} />

        <div style={inlineStyles.content}>
          <div style={inlineStyles.eyebrow}>
            <Sparkles style={{ width: '0.75rem', height: '0.75rem' }} />
            Error 404
          </div>

          <div style={inlineStyles.big}>
            <div style={inlineStyles.fourGlow} aria-hidden="true">404</div>
            <div style={inlineStyles.four}>404</div>
          </div>

          <h1 style={inlineStyles.h1}>Lost in translation?</h1>
          <p style={inlineStyles.p}>
            The page you’re looking for doesn’t exist — or maybe it was translated out of existence.
          </p>
          <p style={inlineStyles.pSub}>
            Try the homepage, or jump straight to the product you came for.
          </p>

          <div style={inlineStyles.ctas}>
            <Link href="/en/" style={inlineStyles.ctaPrimary}>
              <Home style={{ width: '1rem', height: '1rem' }} />
              Back to home
              <ArrowRight style={{ width: '0.875rem', height: '0.875rem' }} />
            </Link>
            <Link href="/en/desktop" style={inlineStyles.ctaSecondary}>
              <Download style={{ width: '1rem', height: '1rem' }} />
              Download Desktop
            </Link>
            <Link href="/en/live" style={inlineStyles.ctaGhost}>
              <MonitorPlay style={{ width: '1rem', height: '1rem' }} />
              Live (soon)
            </Link>
          </div>
        </div>

        <div style={inlineStyles.shortcuts}>
          <div style={inlineStyles.card}>
            <div style={inlineStyles.shortcutsLabel}>
              <Sparkles style={{ width: '0.875rem', height: '0.875rem' }} />
              Popular pages
            </div>
            <div style={inlineStyles.shortcutsGrid}>
              <Link href="/en/" style={inlineStyles.shortcut}>
                <span>Homepage</span><ArrowRight style={{ width: '0.875rem', height: '0.875rem' }} />
              </Link>
              <Link href="/en/desktop" style={inlineStyles.shortcut}>
                <span>Download Desktop</span><ArrowRight style={{ width: '0.875rem', height: '0.875rem' }} />
              </Link>
              <Link href="/en/live" style={inlineStyles.shortcut}>
                <span>Live (soon)</span><ArrowRight style={{ width: '0.875rem', height: '0.875rem' }} />
              </Link>
              <Link href="/en/#pricing" style={inlineStyles.shortcut}>
                <span>Pricing</span><ArrowRight style={{ width: '0.875rem', height: '0.875rem' }} />
              </Link>
            </div>
          </div>
        </div>
      </body>
    </html>
  );
}
