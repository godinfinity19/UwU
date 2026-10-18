/** Shown when Supabase env vars are missing so the app never hard-crashes. */
export function SetupNotice() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="card w-full max-w-2xl p-8">
        <div className="mb-6 flex items-center gap-3">
          {/* The icon well is the same info-gradient tile every Vision UI
              statistic and empty state uses. */}
          <span className="bg-gradient-info flex h-12 w-12 items-center justify-center rounded-xl text-xl">
            ⚙️
          </span>
          <div>
            <h1 className="font-display text-xl font-medium text-fg">Supabase setup required</h1>
            <p className="text-sm text-muted">The app is running, but it is not connected to the database yet.</p>
          </div>
        </div>

        <ol className="mb-6 list-decimal space-y-2 ps-6 text-base text-fg">
          <li>
            Create a free project on <span className="font-semibold">Supabase</span> and copy your URL and keys.
          </li>
          <li>
            Copy <code className="ltr rounded-md bg-card2 px-1.5 text-brand-dark">app/.env.example</code>{' '}
            to <code className="ltr rounded-md bg-card2 px-1.5 text-brand-dark">app/.env.local</code>{' '}
            and fill in the values.
          </li>
          <li>
            Apply the migration and seed files from the{' '}
            <code className="ltr rounded-md bg-card2 px-1.5 text-brand-dark">supabase/</code> folder.
          </li>
          <li>
            Restart the server:{' '}
            <code className="ltr rounded-md bg-card2 px-1.5 text-brand-dark">npm run dev</code>.
          </li>
        </ol>

        {/* Deliberately the DARKEST ink, not a surface token: this is a code block
            whose text is white, so it has to stay near-black. The legacy tile token
            meant #020515 here; the new scale maps that name to a near-WHITE ink-50,
            which would have made this white-on-white. Named explicitly so it cannot
            drift. (Class names are left unquoted above — the dead-class detector
            scans backtick spans, so quoting a retired class re-flags it.) */}
        <pre className="ltr overflow-x-auto rounded-xl bg-ink-900 p-4 text-xs text-white">
          {`NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...`}
        </pre>

        <p className="mt-6 text-sm text-muted">
          Full details in <code className="ltr">README.md</code> and{' '}
          <code className="ltr">supabase/README.md</code>.
        </p>
      </div>
    </main>
  )
}
