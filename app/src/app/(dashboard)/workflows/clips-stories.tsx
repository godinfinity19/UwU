'use client';

import { useState } from 'react';

import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button, ButtonLink } from '@/components/ui/Button';

import type { Clip, ClipFiles } from './clips-model';
import { draftAccountsOf, type RunPublishingState } from './clips-publish';
import { useClipsSource } from './clips-source';
import { StoryDialog, type StoryClip } from './publish/story-dialog';
import { storiesToSend, storyAccountsOf } from './publish/story-model';

/**
 * ── A stories run's gallery, published as one (StoryX, ADR-141 #5) ───────────
 *
 * Above the stories a run made: "Publish the stories", which puts every story a story can be on one timeline (the first
 * now or at a time, each after it a gap later); or the way to connect a Facebook Page or an Instagram account where
 * none is connected. Each story's own card publishes that story alone, at a time chosen by hand.
 */

/** A story as the publish window shows and sends it, from what the run made and where its files are served. */
export function storyClipOf(clip: Clip, file: ClipFiles): StoryClip {
  return { n: clip.n, seconds: clip.seconds, preview: clip.preview ? file.preview : null, poster: file.poster };
}

export function PublishStories({
  runId,
  clips,
  publishing,
  version = null,
}: {
  runId: string;
  clips: readonly Clip[];
  publishing: RunPublishingState;
  /** the burn of hook lines whose stories are shown (ADR-141 #3), so the window plays them and never a copy kept from before */
  version?: string | null;
}) {
  const t = useT();
  const { files } = useClipsSource();
  const { view } = useWorkspace();
  const mayPost = can(useRole(), 'publishing.post');
  const [open, setOpen] = useState(false);
  const { state } = publishing;
  if (!mayPost || !state) return null;

  const { going, left } = storiesToSend(clips);
  const stories = going.flatMap((n) => {
    const clip = clips.find((candidate) => candidate.n === n);
    return clip ? [storyClipOf(clip, files(runId, n, version))] : [];
  });
  // every story sent fits, so the accounts are held only by a length none of them has
  const longest = stories.reduce<number | null>((most, story) => Math.max(most ?? 0, story.seconds ?? 0), null);
  const accounts = storyAccountsOf(draftAccountsOf(state, null), longest);
  if (accounts.length === 0) {
    return (
      <ButtonLink href="/publishing" size="sm" variant="paper" icon="link">
        {t('clips.publish.connect')}
      </ButtonLink>
    );
  }
  if (stories.length === 0) return null;
  // the accounts the run was started for ("Customise"), kept with it (ADR-114 #9)
  const meant = view.data.runs.find((run) => run.id === runId)?.request?.destinations ?? [];
  const theirs = state.publications.filter((publication) => going.includes(publication.clipNumber));

  return (
    <>
      {/* the window is the busy state: the button that opens it never disables itself */}
      <Button size="sm" variant="solid" icon="send" onClick={() => setOpen(true)}>
        {t('clips.story.publishAll')}
      </Button>
      {open ? (
        <StoryDialog
          runId={runId}
          stories={stories}
          left={left}
          total={clips.length}
          accounts={accounts}
          meant={meant}
          publications={theirs}
          onClose={() => setOpen(false)}
          onSent={publishing.reload}
        />
      ) : null}
    </>
  );
}
