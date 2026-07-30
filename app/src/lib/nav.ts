import type { IconName } from '@/components/ui/Icon';
import type { CapabilityKey } from '@/lib/capability';
import type { MessageKey } from '@/lib/messages';

/**
 * The single source of navigation.
 *
 * The sidebar, the mobile bar, the command palette and the condensed page title
 * all read this array. Four places each keeping their own copy of the route list
 * is how a product ends up with a page that exists but cannot be reached.
 *
 * Labels are **message keys**, not strings. A display string sitting in a data
 * module can only ever be one language — which is exactly the mistake that made
 * the first pass untranslatable.
 */

export type NavItem = {
  href: string;
  labelKey: MessageKey;
  icon: IconName;
  /** matched as a prefix so detail pages keep their parent lit */
  owns?: string[];
  /** when set, the item renders with its state — a nav that admits what is empty */
  capability?: CapabilityKey;
  /** searched in the palette, in both languages */
  keywords?: string[];
};

export type NavGroup = { labelKey: MessageKey; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    labelKey: 'nav.group.work',
    items: [
      { href: '/overview', labelKey: 'nav.overview', icon: 'dashboard', keywords: ['overview', 'home', 'نظرة', 'الرئيسية'] },
      { href: '/studio', labelKey: 'nav.studio', icon: 'film', owns: ['/studio'], keywords: ['source', 'مصادر', 'فيديو'] },
      { href: '/pipeline', labelKey: 'nav.pipeline', icon: 'layers', keywords: ['review', 'مراجعة', 'مسوّدات', 'drafts'] },
      { href: '/content', labelKey: 'nav.content', icon: 'library', keywords: ['archive', 'أرشيف', 'مكتبة', 'library'] },
      { href: '/calendar', labelKey: 'nav.calendar', icon: 'calendar', keywords: ['schedule', 'جدولة', 'مواعيد'] },
    ],
  },
  {
    labelKey: 'nav.group.plan',
    items: [
      { href: '/analytics', labelKey: 'nav.analytics', icon: 'gauge', keywords: ['insights', 'أرقام', 'أفضل وقت', 'best time'] },
      { href: '/goals', labelKey: 'nav.goals', icon: 'goals', keywords: ['targets', 'وتيرة', 'pace'] },
      { href: '/opportunities', labelKey: 'nav.opportunities', icon: 'sparkles', owns: ['/opportunities'], keywords: ['rules', 'توصيات'] },
      { href: '/ideas', labelKey: 'nav.ideas', icon: 'ideas', owns: ['/ideas'], keywords: ['content ideas', 'أفكار'] },
      /* «الخطط» used to point at `/plans` here. That page rendered the `plans`
         TABLE — an editorial work plan (title, horizon, a steps checklist) with
         no create, no tick and no writer anywhere in the codebase, whose own
         empty state sent the reader to Opportunities instead. The word is now
         reserved for the SUBSCRIPTION package, which lives in Settings and in
         Usage & Quota. */
      { href: '/tools', labelKey: 'nav.tools', icon: 'tool', owns: ['/tools'], keywords: ['cost', 'أسعار', 'بدائل', 'price'] },
    ],
  },
  {
    labelKey: 'nav.group.system',
    items: [
      { href: '/connections', labelKey: 'nav.connections', icon: 'link', keywords: ['oauth', 'n8n', 'ربط', 'connect'] },
      { href: '/profile', labelKey: 'nav.profile', icon: 'user', keywords: ['ai context', 'سياق', 'نبرة', 'tone'] },
      { href: '/settings', labelKey: 'nav.settings', icon: 'settings', keywords: ['preferences', 'حدود', 'limits'] },
      { href: '/team', labelKey: 'nav.team', icon: 'team', owns: ['/team'], keywords: ['roles', 'أدوار', 'صلاحيات'] },
      { href: '/billing/credits', labelKey: 'nav.credits', icon: 'credits', keywords: ['usage', 'فواتير', 'تكلفة', 'cost'] },
      { href: '/assistant', labelKey: 'nav.assistant', icon: 'bot', capability: 'assistant.chat', keywords: ['chat', 'شات', 'ذكاء'] },
    ],
  },
];

export const HELP: NavItem = { href: '/help', labelKey: 'nav.help', icon: 'help', keywords: ['docs', 'شرح', 'قواعد', 'rules'] };

export const ALL_NAV: NavItem[] = [...NAV.flatMap((g) => g.items), HELP];

export function isActive(pathname: string, item: NavItem): boolean {
  if (pathname === item.href) return true;
  const prefixes = item.owns ?? [item.href];
  return prefixes.some((p) => pathname.startsWith(`${p}/`));
}

/** the key the condensed topbar renders, resolved from the same list */
export function titleKeyFor(pathname: string): MessageKey {
  return ALL_NAV.find((i) => isActive(pathname, i))?.labelKey ?? 'app.name';
}
