import type { Metadata } from 'next';

import { Landing } from './_site/Landing';

/**
 * The root domain — uwumat9.com — is the public site.
 *
 * This file used to `redirect('/overview')`. It does not any more, because the
 * dashboard is moving to its own host (dashboard.uwumat9.com) where `/overview`
 * stays exactly where it is. Nothing about the app's routes changed; only what
 * answers `/`.
 *
 * A server component, so it can export metadata. The page body is a client
 * component because it hands formatter functions to `CountUp`, and a function
 * cannot cross the server→client boundary.
 */
export const metadata: Metadata = {
  title: 'UwUMat9 — فيديو واحد يدخل، كل المنصات تخرج',
  description:
    'ارفع فيديو واحد. الاستديو يقصّه لمقاطع قصيرة، يكتب الكابشن، ويجدول النشر على يوتيوب وتيك توك وإنستجرام وفيسبوك وسناب شات — من مكان واحد.',
  openGraph: {
    title: 'UwUMat9 — فيديو واحد يدخل، كل المنصات تخرج',
    description: 'مصنع محتوى مؤتمت: قص، كابشن، جدولة، ونشر على خمس منصات من رفعة واحدة.',
    type: 'website',
  },
};

export default function RootPage() {
  return <Landing />;
}
