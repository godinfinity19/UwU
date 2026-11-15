import type { IconName } from '@/components/ui/Icon';
import type { MessageKey } from '@/lib/messages';

/**
 * The single source of navigation.
 *
 * The sidebar, the mobile bar, the command palette and the condensed page title
 * all read this array. Four places each keeping their own copy of the route list
 * is how a product ends up with a page that exists but cannot be reached.
 *
 * Labels are **message keys**, not strings (ADR-057).
 */

export type NavItem = {
  href: string;
  labelKey: MessageKey;
  icon: IconName;
  /** matched as a prefix so detail pages keep their parent lit */
  owns?: string[];
  /** searched in the palette, in both languages */
  keywords?: string[];
};

export type NavGroup = { labelKey: MessageKey; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    labelKey: 'nav.group.workspace',
    items: [
      { href: '/overview', labelKey: 'nav.overview', icon: 'dashboard', keywords: ['overview', 'home', 'نظرة', 'الرئيسية'] },
      { href: '/engines', labelKey: 'nav.engines', icon: 'automations', keywords: ['n8n', 'make', 'zapier', 'albato', 'connect', 'محرك', 'ربط'] },
      { href: '/workflows', labelKey: 'nav.workflows', icon: 'branch', owns: ['/workflows'], keywords: ['templates', 'catalogue', 'قوالب', 'مسار'] },
      { href: '/runs', labelKey: 'nav.runs', icon: 'activity', keywords: ['processing', 'runs', 'executions', 'history', 'معالجة', 'تشغيلات', 'تنفيذ', 'سجل'] },
      { href: '/servers', labelKey: 'nav.servers', icon: 'server', keywords: ['vps', 'managed', 'hosting', 'خادم', 'استضافة'] },
    ],
  },
  {
    labelKey: 'nav.group.org',
    items: [
      // the accounts an organisation publishes to, connected once for all its workflows (ADR-108); the workspace group is the phone's dock of five
      { href: '/publishing', labelKey: 'nav.publishing', icon: 'send', keywords: ['facebook', 'instagram', 'publish', 'accounts', 'نشر', 'حسابات'] },
      { href: '/team', labelKey: 'nav.team', icon: 'team', owns: ['/team'], keywords: ['members', 'roles', 'invite', 'فريق', 'أدوار'] },
      { href: '/billing', labelKey: 'nav.billing', icon: 'credits', keywords: ['plan', 'invoice', 'price', 'فوترة', 'خطة'] },
      { href: '/settings', labelKey: 'nav.settings', icon: 'settings', keywords: ['organization', 'slug', 'إعدادات', 'مؤسسة'] },
    ],
  },
];

export const HELP: NavItem = { href: '/help', labelKey: 'nav.help', icon: 'help', keywords: ['docs', 'faq', 'شرح', 'مساعدة'] };
export const ACCOUNT: NavItem = { href: '/account', labelKey: 'nav.account', icon: 'user', keywords: ['profile', 'password', 'حساب'] };

/**
 * The installation's own tools (ADR-087). Shown to platform administrators
 * only — the shell is told by the server — and kept out of `ALL_NAV`, so the
 * command palette never offers it to anyone else; the page is a 404 for them.
 */
export const PLATFORM: NavItem = { href: '/platform', labelKey: 'nav.platform', icon: 'shield' };

export const ALL_NAV: NavItem[] = [...NAV.flatMap((g) => g.items), HELP, ACCOUNT];

/** the five the mobile bar shows — the workspace group, no more */
export const MOBILE_NAV: NavItem[] = NAV[0]?.items ?? [];

export function isActive(pathname: string, item: NavItem): boolean {
  if (pathname === item.href) return true;
  const prefixes = item.owns ?? [item.href];
  return prefixes.some((p) => pathname.startsWith(`${p}/`));
}

/** the key the condensed topbar renders, resolved from the same list */
export function titleKeyFor(pathname: string): MessageKey {
  return [...ALL_NAV, PLATFORM].find((i) => isActive(pathname, i))?.labelKey ?? 'app.name';
}
