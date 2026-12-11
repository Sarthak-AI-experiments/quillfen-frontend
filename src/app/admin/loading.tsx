export default function Loading() {
  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="h-8 w-72 skeleton" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="bg-surface rounded-lg border p-4 space-y-2">
            <div className="h-3 w-20 skeleton" />
            <div className="h-8 w-16 skeleton" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-surface rounded-lg border p-4 space-y-3">
          {[0,1,2,3,4].map((i) => (
            <div key={i} className="h-4 skeleton" style={{ width: `${100 - i * 8}%` }} />
          ))}
        </div>
        <div className="bg-surface rounded-lg border p-4 space-y-3">
          {[0,1,2,3,4].map((i) => (
            <div key={i} className="h-4 skeleton" />
          ))}
        </div>
      </div>
    </div>
  );
}
