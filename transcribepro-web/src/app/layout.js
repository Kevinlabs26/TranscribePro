import './globals.css';

export const metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://transcribepro.com'),
  // Each page's generateMetadata sets its own <title> literal (e.g. "Download
  // TranscribePro Desktop for Windows"). The earlier template "%s · TranscribePro"
  // produced duplicates like "Download ... Windows · TranscribePro · TranscribePro"
  // because the page already ends with "TranscribePro". A no-op template keeps
  // every title exactly as the page author wrote it.
  title: { default: 'TranscribePro', template: '%s' },
  description: 'Real-time speech translation for Desktop and browser. BYO or cloud.',
};

export default function RootLayout({ children }) {
  return children;
}
