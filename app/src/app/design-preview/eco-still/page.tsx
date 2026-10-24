import { notFound } from 'next/navigation';

import { isDesignPreviewEnabled } from '@/lib/env';

import { EcoStill } from './eco-still';

export const dynamic = 'force-dynamic';

/**
 * The hero scene drawn once, at a fixed moment, on a transparent canvas — the
 * page `npm run eco:still` photographs into `public/brand/eco-hero*.webp`. A
 * development tool like the rest of the design preview: without
 * `UWU_DESIGN_PREVIEW=1` it is a 404.
 */
export default async function EcoStillPage(props: { searchParams: Promise<{ size?: string; quality?: string }> }) {
  if (!isDesignPreviewEnabled()) notFound();
  const { size, quality } = await props.searchParams;
  const px = Math.min(2048, Math.max(256, Number(size) || 1120));
  const q = Math.min(1, Math.max(0.5, Number(quality) || 0.8));
  return <EcoStill size={px} quality={q} />;
}
