// Shown instantly on dashboard navigation while the server renders the page,
// so clicks feel immediate instead of "hanging" (perceived performance).
export default function DashboardLoading() {
  return (
    <div className="animate-pulse">
      <div className="mb-6">
        <div className="h-7 w-48 rounded-lg bg-border/70" />
        <div className="mt-2 h-4 w-72 rounded bg-border/50" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="card p-5">
            <div className="flex items-start justify-between">
              <div className="h-10 w-10 rounded-xl bg-border/70" />
            </div>
            <div className="mt-4 h-7 w-20 rounded bg-border/70" />
            <div className="mt-2 h-4 w-28 rounded bg-border/50" />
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
