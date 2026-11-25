import type { SocialPlatformId } from '@/lib/publishing/platforms';

/**
 * ── A platform's own mark, where no workflow page themes it (the owner's word of 2026-11-25, ADR-135) ──
 *
 * Six platforms wear their official raster file and the colours a workflow page is themed with (`brand.ts`). Every other
 * platform a clip can go to is drawn here, inline, as its owner draws it, in its owner's colour: the path from the file the
 * platform itself serves where we could read one (Pinterest's brand guidelines page, rumble.com's own symbol), otherwise
 * from Simple Icons 16.38.0 (CC0), which traces each mark from the brand's own guidelines. Every colour is measured from the
 * owner's page or file, never typed from memory (ISSUES `ME-56`): where Simple Icons' colour differs from the owner's
 * (Pinterest, Vimeo, Dailymotion), the owner's wins. A logo is never redrawn (`W-38`); `marks.test.ts` holds every platform
 * the product lists to its themed file, its mark here, or its initial until its file comes.
 * Client-safe and copy-free (`docs/research/integrations-thirteen-services.md`).
 */

export type PlatformGlyph = {
  readonly viewBox: string;
  readonly path: string;
  /** the mark's own colour */
  readonly color: string;
  /** what the mark sits on: white, or the ground its owner shows it on (Vimeo's icon on Vimeo Black) */
  readonly ground: string;
  /** the page its drawing and its colour were read from */
  readonly source: string;
};

export const PLATFORM_MARKS: Readonly<Partial<Record<SocialPlatformId, PlatformGlyph>>> = {
  pinterest: {
    // the path of `pinterest.svg` that the guidelines page serves (its secondary black); the primary logo's red, measured
    // from the page's `primary_red_logo.jpg` (Simple Icons writes #BD081C, which the page does not show)
    viewBox: '0 0 24 24',
    path: 'M7.54467 23.1456C7.39492 21.7804 7.49955 20.4758 7.79953 19.2157L8.99946 14.0408C8.80459 13.411 8.65436 12.6905 8.65436 11.9705C8.65436 10.2904 9.46455 9.09042 10.7394 9.09042C11.6244 9.09042 12.2695 9.70531 12.2695 10.8905C12.2695 11.2653 12.1946 11.6854 12.0444 12.1654L11.5193 13.8905C11.4142 14.2208 11.3696 14.5357 11.3696 14.8054C11.3696 16.0054 12.2844 16.6803 13.4546 16.6803C15.5395 16.6803 17.0246 14.5203 17.0246 11.7151C17.0246 8.59505 14.9847 6.60013 11.97 6.60013C8.6102 6.60013 6.48057 8.79042 6.48057 11.8351C6.48057 13.0649 6.85543 14.2049 7.59074 14.9849C7.35076 15.3901 7.09589 15.4649 6.70568 15.4649C5.50575 15.4649 4.36582 13.77 4.36582 11.4598C4.36582 7.46943 7.56051 4.28985 12.0454 4.28985C16.7548 4.28985 19.71 7.57503 19.71 11.6249C19.71 15.6747 16.8302 18.765 13.7253 18.765C12.4951 18.765 11.4152 18.2399 10.6654 17.2947L10.0506 19.785C9.72038 21.0748 9.22553 22.2902 8.43069 23.46C9.55575 23.8051 10.6654 24 12.0007 24C18.6301 24 24 18.6297 24 11.9998C24 5.36987 18.6291 0 11.9993 0C5.36944 0 0 5.37035 0 12.0002C0 17.0255 3.09005 21.3604 7.54467 23.1456Z',
    color: '#E60023',
    ground: '#FFFFFF',
    source: 'https://business.pinterest.com/brand-guidelines/',
  },
  vimeo: {
    // Simple Icons' "v"; the media kit shows the icon in Vimeo White on Vimeo Black and writes both hex values
    viewBox: '0 0 24 24',
    path: 'M23.9765 6.4168c-.105 2.338-1.739 5.5429-4.894 9.6088-3.2679 4.247-6.0258 6.3699-8.2898 6.3699-1.409 0-2.578-1.294-3.553-3.881l-1.9179-7.1138c-.719-2.584-1.488-3.878-2.312-3.878-.179 0-.806.378-1.8809 1.132l-1.129-1.457a315.06 315.06 0 003.501-3.1279c1.579-1.368 2.765-2.085 3.5539-2.159 1.867-.18 3.016 1.1 3.447 3.838.465 2.953.789 4.789.971 5.5069.5389 2.45 1.1309 3.674 1.7759 3.674.502 0 1.256-.796 2.265-2.385 1.004-1.589 1.54-2.797 1.612-3.628.144-1.371-.395-2.061-1.614-2.061-.574 0-1.167.121-1.777.391 1.186-3.8679 3.434-5.7568 6.7619-5.6368 2.4729.06 3.6279 1.664 3.4929 4.7969z',
    color: '#FAFCFD',
    ground: '#141A20',
    source: 'https://vimeo.com/press/media-kit',
  },
  dailymotion: {
    // Simple Icons' "d", traced from careers.dailymotion.com; the colour of the brand mark dailymotion.com serves
    viewBox: '0 0 24 24',
    path: 'M21.823 7.327a11.928 11.928 0 0 0-2.606-3.814 12.126 12.126 0 0 0-3.866-2.57A12.246 12.246 0 0 0 10.617 0H1.831a.602.602 0 0 0-.609.603v3.764c0 .162.064.312.179.426l4.164 4.123a.612.612 0 0 0 .439.177h4.56c.806 0 1.56.313 2.125.88.557.559.856 1.296.843 2.075-.029 1.571-1.343 2.849-2.931 2.849h-6.74a.613.613 0 0 0-.432.176.619.619 0 0 0-.178.427v3.764c0 .162.063.312.178.427l4.139 4.099a.647.647 0 0 0 .476.21h2.572a12.276 12.276 0 0 0 4.733-.945 12.145 12.145 0 0 0 3.866-2.571 11.959 11.959 0 0 0 2.607-3.813c.633-1.479.956-3.051.956-4.67 0-1.619-.321-3.19-.956-4.669l.001-.005ZM2.441 4.118V1.982l2.945 2.755.001 2.297-2.946-2.916Zm4.975 17.813-2.945-2.917v-2.137l2.945 2.755v2.299Zm-2.004-5.832h5.19c2.248 0 4.107-1.807 4.147-4.03a4.027 4.027 0 0 0-1.192-2.937 4.203 4.203 0 0 0-2.996-1.239H6.606V5.216h3.996c1.831 0 3.553.706 4.849 1.986a6.724 6.724 0 0 1-.152 9.736 6.875 6.875 0 0 1-4.697 1.84H8.275L5.412 16.1v-.001Zm15.289.1a10.753 10.753 0 0 1-2.345 3.431 10.91 10.91 0 0 1-3.48 2.314 11.018 11.018 0 0 1-4.26.847H8.633v-2.814h1.916c2.145 0 4.161-.802 5.675-2.254a7.88 7.88 0 0 0 2.451-5.728c0-2.177-.87-4.21-2.451-5.728-1.514-1.454-3.528-2.254-5.675-2.254h-4.16L3.383 1.202h7.234c1.479 0 2.911.285 4.259.847a10.957 10.957 0 0 1 3.48 2.313 10.769 10.769 0 0 1 2.345 3.432c.571 1.33.86 2.743.86 4.202 0 1.46-.289 2.873-.86 4.203Z',
    color: '#0D0D0D',
    ground: '#FFFFFF',
    source: 'https://www.dailymotion.com/',
  },
  reddit: {
    // Simple Icons' Snoo, traced from Reddit's brand page, in the OrangeRed that page writes
    viewBox: '0 0 24 24',
    path: 'M12 0C5.373 0 0 5.373 0 12c0 3.314 1.343 6.314 3.515 8.485l-2.286 2.286C.775 23.225 1.097 24 1.738 24H12c6.627 0 12-5.373 12-12S18.627 0 12 0Zm4.388 3.199c1.104 0 1.999.895 1.999 1.999 0 1.105-.895 2-1.999 2-.946 0-1.739-.657-1.947-1.539v.002c-1.147.162-2.032 1.15-2.032 2.341v.007c1.776.067 3.4.567 4.686 1.363.473-.363 1.064-.58 1.707-.58 1.547 0 2.802 1.254 2.802 2.802 0 1.117-.655 2.081-1.601 2.531-.088 3.256-3.637 5.876-7.997 5.876-4.361 0-7.905-2.617-7.998-5.87-.954-.447-1.614-1.415-1.614-2.538 0-1.548 1.255-2.802 2.803-2.802.645 0 1.239.218 1.712.585 1.275-.79 2.881-1.291 4.64-1.365v-.01c0-1.663 1.263-3.034 2.88-3.207.188-.911.993-1.595 1.959-1.595Zm-8.085 8.376c-.784 0-1.459.78-1.506 1.797-.047 1.016.64 1.429 1.426 1.429.786 0 1.371-.369 1.418-1.385.047-1.017-.553-1.841-1.338-1.841Zm7.406 0c-.786 0-1.385.824-1.338 1.841.047 1.017.634 1.385 1.418 1.385.785 0 1.473-.413 1.426-1.429-.046-1.017-.721-1.797-1.506-1.797Zm-3.703 4.013c-.974 0-1.907.048-2.77.135-.147.015-.241.168-.183.305.483 1.154 1.622 1.964 2.953 1.964 1.33 0 2.47-.81 2.953-1.964.057-.137-.037-.29-.184-.305-.863-.087-1.795-.135-2.769-.135Z',
    color: '#FF4500',
    ground: '#FFFFFF',
    source: 'https://www.redditinc.com/brand',
  },
  rumble: {
    // the symbol `rumble-logo__mark` that rumble.com serves, in its `--rumble-green`
    viewBox: '0 0 32 34',
    path: 'M19.1 19a2.5 2.5 0 0 0 0-4c-2-1.5-4-2.8-6.2-3.7-1.5-.7-3.2.2-3.4 1.9-.4 2.5-.5 5.1-.2 7.5a2.4 2.4 0 0 0 3.4 2 28.3 28.3 0 0 0 6.4-3.6Zm10-7.3a7.8 7.8 0 0 1 0 10.8c-5.2 5.3-11.6 9-18.8 10.7a7.3 7.3 0 0 1-8.8-5A39.6 39.6 0 0 1 1.7 6 7.3 7.3 0 0 1 10.3.7c7 1.6 13.7 5.7 18.7 11Z',
    color: '#85C742',
    ground: '#FFFFFF',
    source: 'https://rumble.com/',
  },
};

/** A platform's mark when one is drawn here; null for a platform with a themed file or none yet. */
export function markOf(id: SocialPlatformId): PlatformGlyph | null {
  return PLATFORM_MARKS[id] ?? null;
}
