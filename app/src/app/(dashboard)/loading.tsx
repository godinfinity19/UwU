// Shown instantly on dashboard navigation while the server renders the page,
// so clicks feel immediate instead of "hanging" (perceived performance).
// Skeletons are hairline cards with neutral placeholder bars — no shadows.
export default function DashboardLoading() {
  return (
    <div className="animate-pulse">
      <div className="mb-8">
        <div className="h-8 w-48 rounded-pill bg-border/70" />
        <div className="mt-3 h-4 w-72 rounded-pill bg-border/50" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="card p-6">
            <div className="flex items-start justify-between">
              <div className="h-10 w-10 rounded-md bg-border/70" />
            </div>
            <div className="mt-5 h-8 w-20 rounded-pill bg-border/70" />
            <div className="mt-2 h-4 w-28 rounded-pill bg-border/50" />
          </div>
        ))}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="card h-64 lg:col-span-2" />
        <div className="card h-64" />
      </div>
    </div>
  )
}
