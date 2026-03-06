import { cn } from "@/lib/utils";

export function HeroSkeleton() {
  return (
    <section className="relative pt-32 pb-20 md:pt-40 md:pb-28 overflow-hidden bg-stone-900">
      <div className="absolute inset-0 bg-gradient-to-b from-stone-800 to-stone-900 animate-pulse" />
      <div className="container mx-auto px-4 max-w-7xl relative z-10">
        <div className="text-center mb-10 space-y-4">
          <div className="h-8 w-48 bg-stone-700 rounded mx-auto animate-pulse" />
          <div className="h-12 w-96 bg-stone-700 rounded mx-auto animate-pulse" />
          <div className="h-6 w-80 bg-stone-700 rounded mx-auto animate-pulse" />
        </div>
        <div className="flex justify-center">
          <div className="w-64 h-80 bg-stone-700 rounded-lg animate-pulse" />
        </div>
      </div>
    </section>
  );
}

export function ArticleCardSkeleton() {
  return (
    <div className="bg-white rounded-xl overflow-hidden border border-stone-200 animate-pulse">
      <div className="aspect-video bg-stone-200" />
      <div className="p-5 space-y-3">
        <div className="h-4 w-20 bg-stone-200 rounded" />
        <div className="h-6 w-full bg-stone-200 rounded" />
        <div className="h-4 w-3/4 bg-stone-200 rounded" />
        <div className="flex gap-2">
          <div className="h-6 w-16 bg-stone-200 rounded-full" />
          <div className="h-6 w-16 bg-stone-200 rounded-full" />
        </div>
      </div>
    </div>
  );
}

export function ArticleListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {Array.from({ length: count }).map((_, i) => (
        <ArticleCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="bg-white rounded-2xl p-6 shadow-lg animate-pulse">
      <div className="aspect-square bg-stone-200 rounded-xl mb-4" />
      <div className="space-y-2">
        <div className="h-6 w-3/4 bg-stone-200 rounded" />
        <div className="h-4 w-1/2 bg-stone-200 rounded" />
        <div className="h-8 w-full bg-stone-200 rounded mt-4" />
      </div>
    </div>
  );
}

export function ContentSkeleton({ lines = 5 }: { lines?: number }) {
  return (
    <div className="space-y-3 animate-pulse">
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          className={cn(
            "h-4 bg-stone-200 rounded",
            i === lines - 1 ? "w-2/3" : "w-full"
          )}
        />
      ))}
    </div>
  );
}

export function TableRowSkeleton({ columns = 5 }: { columns?: number }) {
  return (
    <tr className="animate-pulse">
      {Array.from({ length: columns }).map((_, i) => (
        <td key={i} className="px-4 py-3">
          <div className="h-4 bg-stone-200 rounded w-full" />
        </td>
      ))}
    </tr>
  );
}

export function TableSkeleton({ rows = 5, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <tbody>
      {Array.from({ length: rows }).map((_, i) => (
        <TableRowSkeleton key={i} columns={columns} />
      ))}
    </tbody>
  );
}

export function PageSkeleton() {
  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <div className="h-20 bg-white shadow-sm animate-pulse" />
      <div className="container mx-auto px-4 py-12 max-w-4xl">
        <div className="space-y-6">
          <div className="h-10 w-2/3 bg-stone-200 rounded animate-pulse" />
          <ContentSkeleton lines={8} />
          <div className="h-64 bg-stone-200 rounded-xl animate-pulse" />
          <ContentSkeleton lines={6} />
        </div>
      </div>
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-10 bg-stone-200 rounded" />
      <div className="h-10 bg-stone-200 rounded" />
      <div className="grid grid-cols-2 gap-4">
        <div className="h-10 bg-stone-200 rounded" />
        <div className="h-10 bg-stone-200 rounded" />
      </div>
      <div className="h-12 bg-primary/30 rounded" />
    </div>
  );
}
