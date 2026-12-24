/**
 * The videos the preview's channel holds, by the file each is in an archive. The UI gate packs these very files into
 * the archive it chooses (`scripts/ui-check.mjs`), so this file imports nothing: a script loads it under plain Node.
 */
export const TAKEOUT_FILES = {
  ready: { name: 'a-whole-year-of-the-podcast.mp4', size: 1111, title: 'A whole year of the podcast' },
  readyArabic: { name: 'اسئلة-المتابعين.mp4', size: 2222, title: 'أسئلة المتابعين: الحلقة الأولى' },
  waiting: { name: 'the-tower-card.mp4', size: 3333, title: 'The tower card, explained slowly' },
  started: { name: 'the-moon-card.mp4', size: 4444, title: 'What the moon card asks of you' },
  unmatched: { name: 'holiday-on-the-coast.mp4', size: 5555 },
} as const;
