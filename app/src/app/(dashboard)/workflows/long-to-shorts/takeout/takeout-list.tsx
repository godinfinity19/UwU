'use client';

import Image from 'next/image';

import { fileSize } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { useLocale, useT } from '@/lib/prefs';
import { Icon } from '@/components/ui/Icon';

import type { Group, Row } from './prepare';

/** The groups in the order they are read, each under its own head. */
const GROUPS: readonly { readonly group: Group; readonly head: MessageKey; readonly hint?: MessageKey }[] = [
  { group: 'waiting', head: 'takeout.group.waiting' },
  { group: 'ready', head: 'takeout.group.ready' },
  { group: 'started', head: 'takeout.group.started', hint: 'takeout.group.started.hint' },
  { group: 'unmatched', head: 'takeout.group.unmatched' },
];

/** What the archive holds: the videos of the person's channels, to pick from, and the ones on none of them. */
export function TakeoutList({ rows, picked, onToggle }: { rows: readonly Row[]; picked: ReadonlySet<string>; onToggle: (key: string) => void }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <p className="text-body text-ink-700">{t('takeout.found', { n: rows.length })}</p>
        <p className="text-xs text-ink-600">{t('takeout.parts')}</p>
      </div>
      {GROUPS.map(({ group, head, hint }) => {
        const held = rows.filter((row) => row.group === group);
        if (held.length === 0) return null;
        return (
          <section key={group} aria-labelledby={`takeout-${group}`} className="flex flex-col gap-2">
            <h3 id={`takeout-${group}`} className="eyebrow">
              {t(head)}
            </h3>
            {hint ? <p className="text-xs text-ink-600">{t(hint)}</p> : null}
            <ul className="flex flex-col gap-2">
              {held.map((row) => (
                <li key={row.key}>
                  {group === 'unmatched' ? (
                    <div className="sheet-note flex items-center rounded-in p-2.5">
                      <Named row={row} />
                    </div>
                  ) : (
                    <label className="sheet-tile flex cursor-pointer items-center gap-3 rounded-in p-2.5">
                      <input
                        type="checkbox"
                        checked={picked.has(row.key)}
                        onChange={() => onToggle(row.key)}
                        className="size-4 shrink-0 accent-[color:var(--brand-600)]"
                      />
                      <Picture src={row.video?.picture ?? null} />
                      <Named row={row} />
                    </label>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Picture({ src }: { src: string | null }) {
  return (
    <span aria-hidden className="relative grid h-10 w-[60px] shrink-0 place-items-center overflow-hidden rounded-sm bg-ink-100 text-ink-500">
      {src ? <Image src={src} alt="" fill unoptimized className="object-cover" /> : <Icon name="film" size={16} />}
    </span>
  );
}

/** A video by its title on the channel, and the file in the archive under it. */
function Named({ row }: { row: Row }) {
  const locale = useLocale();
  return (
    <span className="min-w-0 flex-1">
      <span dir="auto" className="align-page block truncate text-body font-semibold text-ink-900">
        {row.video?.title || row.name}
      </span>
      <span className="tnum flex gap-1.5 text-xs text-ink-600">
        <bdi className="min-w-0 truncate">{row.name}</bdi>
        <span aria-hidden>·</span>
        <bdi className="shrink-0">{fileSize(row.file.entry.size, locale)}</bdi>
      </span>
    </span>
  );
}
