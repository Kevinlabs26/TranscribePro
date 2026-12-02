import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import LegalPage from '@/components/LegalPage';
import { getTranslations } from 'next-intl/server';
import { buildPageMetadata, breadcrumbLd } from '@/lib/seo';
import JsonLd from '@/components/JsonLd';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'seo.privacy' });
  return buildPageMetadata({
    locale,
    path: '/privacy',
    title: t('title'),
    description: t('description'),
    keywords: t('keywords'),
  });
}

export default async function PrivacyPage({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'privacy' });

  const sections = [
    { id: 'overview', title: t('s1Title'), body: <p>{t('s1Body')}</p> },
    { id: 'data', title: t('s2Title'), body: <p>{t('s2Body')}</p> },
    {
      id: 'principles', title: t('s3Title'),
      body: (
        <ul className="list-disc pl-6 space-y-2 marker:text-violet-500">
          <li><strong>{t('s3ItemLabel1')}</strong> {t('s3Item1')}</li>
          <li><strong>{t('s3ItemLabel2')}</strong> {t('s3Item2')}</li>
          <li><strong>{t('s3ItemLabel3')}</strong> {t('s3Item3')}</li>
          <li><strong>{t('s3ItemLabel4')}</strong> {t('s3Item4')}</li>
        </ul>
      ),
    },
    { id: 'retention', title: t('s4Title'), body: <p>{t('s4Body')}</p> },
    {
      id: 'your-rights', title: t('s5Title'),
      body: (
        <ul className="list-disc pl-6 space-y-2 marker:text-violet-500">
          <li>{t('s5Item1')}</li>
          <li>{t('s5Item2')}</li>
          <li>{t('s5Item3')}</li>
        </ul>
      ),
    },
    {
      id: 'contact', title: t('s6Title'),
      body: (
        <p>
          {t('s6Body')}{' '}
          <a href="mailto:support@transcribepro.com" className="text-violet-600 dark:text-violet-400 hover:underline font-medium">support@transcribepro.com</a>
        </p>
      ),
    },
  ];

  const privacyLabel = t('pageTitle');
  return (
    <>
      <JsonLd data={breadcrumbLd(locale, [
        { name: 'TranscribePro', path: '' },
        { name: privacyLabel, path: '/privacy' },
      ])} />
      <SiteHeader variant="solid" />

      <LegalPage
        pageTitle={t('pageTitle')}
        updated={t('updated')}
        note={locale !== 'en' ? t('note') : ''}
        sections={sections}
      />
      <SiteFooter />
    </>
  );
}
