import type { Metadata } from 'next';
import { getCurrentSession } from '@/lib/auth/next';
import { LandingPage } from '@/components/landing/landing-page';
import './landing.css';

const TITLE = 'GMMS — Every order. One clear thread.';
const DESCRIPTION =
  'GMMS brings buyer inquiries, costing, quotations, T&A, samples, production, quality and shipment into one workspace for apparel factories and buying houses.';

export const metadata: Metadata = {
  metadataBase: new URL('https://gmms.clothcalc.workers.dev'),
  title: {
    absolute: TITLE
  },
  description: DESCRIPTION,
  alternates: {
    canonical: '/'
  },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: '/',
    siteName: 'GMMS',
    type: 'website',
    locale: 'en_US',
    images: [
      {
        url: '/landing/og.jpg',
        width: 1200,
        height: 630,
        alt: 'GMMS — every order on one clear thread, from buyer inquiry to shipment.'
      }
    ]
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: ['/landing/og.jpg']
  }
};

export default async function HomePage() {
  let signedIn = false;
  try {
    signedIn = Boolean(await getCurrentSession());
  } catch {
    signedIn = false;
  }
  return <LandingPage signedIn={signedIn} />;
}
