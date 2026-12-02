import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import LegalPage from '@/components/LegalPage';
import { getTranslations } from 'next-intl/server';
import { buildPageMetadata, breadcrumbLd } from '@/lib/seo';
import JsonLd from '@/components/JsonLd';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'seo.terms' });
  return buildPageMetadata({
    locale,
    path: '/terms',
    title: t('title'),
    description: t('description'),
    keywords: t('keywords'),
  });
}

export default async function TermsPage({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'terms' });

  const sections = [
    { id: 'overview', title: t('s1Title'), body: <p>{t('s1Body')}</p> },
    {
      id: 'products', title: t('s2Title'),
      body: (
        <ul className="list-disc pl-6 space-y-2 marker:text-violet-500">
          <li><strong>{t('s2ItemLabel1')}</strong> {t('s2Item1')}</li>
          <li><strong>{t('s2ItemLabel2')}</strong> {t('s2Item2')}</li>
          <li><strong>{t('s2ItemLabel3')}</strong> {t('s2Item3')}</li>
          <li><strong>{t('s2ItemLabel4')}</strong> {t('s2Item4')}</li>
        </ul>
      ),
    },
    { id: 'accounts', title: t('s3Title'), body: <p>{t('s3Body')}</p> },
    {
      id: 'prohibited', title: t('s4Title'),
      body: (
        <>
          <p>{t('s4Intro')}</p>
          <ul className="list-disc pl-6 space-y-2 marker:text-violet-500 mt-2">
            <li><strong>{t('s4ItemLabel1')}</strong> {t('s4Item1')}</li>
            <li><strong>{t('s4ItemLabel2')}</strong> {t('s4Item2')}</li>
            <li><strong>{t('s4ItemLabel3')}</strong> {t('s4Item3')}</li>
          </ul>
        </>
      ),
    },
    { id: 'liability', title: t('s5Title'), body: <p>{t('s5Body')}</p> },
    { id: 'changes', title: t('s6Title'), body: <p>{t('s6Body')}</p> },
    {
      id: 'contact', title: t('s7Title'),
      body: (
        <p>
          {t('s7Body')}{' '}
          <a href="mailto:support@transcribepro.com" className="text-violet-600 dark:text-violet-400 hover:underline font-medium">support@transcribepro.com</a>
        </p>
      ),
    },
  ];

  const termsLabel = t('pageTitle');
  return (
    <>
      <JsonLd data={breadcrumbLd(locale, [
        { name: 'TranscribePro', path: '' },
        { name: termsLabel, path: '/terms' },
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
