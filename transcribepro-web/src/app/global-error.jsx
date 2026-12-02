'use client';

import Link from 'next/link';

// Root-level error fallback. Used when an error happens in the [locale]
// layout itself — there's no NextIntlClientProvider to translate from,
// so we hardcode a minimal English message. The user can still navigate
// to the homepage; everything else is a courtesy.
export default function GlobalError({ reset }) {
  return (
    <html lang="en">
      <body style={{fontFamily: 'system-ui, -apple-system, sans-serif', margin: 0, padding: 0, background: '#0a0a0a', color: '#fafafa', minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
        <div style={{textAlign: 'center', maxWidth: '28rem', padding: '1.5rem'}}>
          <div style={{fontSize: '3rem', fontWeight: 800, background: 'linear-gradient(135deg, #7c3aed, #3b82f6)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', marginBottom: '0.75rem'}}>500</div>
          <h1 style={{fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.5rem'}}>Something went wrong</h1>
          <p style={{color: '#a1a1aa', marginBottom: '1.5rem'}}>An error occurred. Please try again, or come back later.</p>
          <div style={{display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap'}}>
            <button onClick={() => reset()} style={{background: 'linear-gradient(135deg, #7c3aed, #3b82f6)', color: 'white', border: 0, padding: '0.625rem 1.25rem', borderRadius: '0.5rem', fontWeight: 500, cursor: 'pointer'}}>Try again</button>
            <Link href="/en/" style={{background: 'transparent', color: '#fafafa', border: '1px solid #3f3f46', padding: '0.625rem 1.25rem', borderRadius: '0.5rem', fontWeight: 500, textDecoration: 'none', display: 'inline-block'}}>Home</Link>
          </div>
        </div>
      </body>
    </html>
  );
}
