import { loadCourses, groupByShelf, SHELF_LABELS } from "@/lib/content/load";
import { CourseCard } from "@/components/CourseCard";
import type { Shelf } from "@/lib/content/schema";

const SHELF_ORDER: Shelf[] = ["basics", "applied", "cert"];

export default function CatalogPage() {
  const grouped = groupByShelf(loadCourses());

  return (
    <div className="space-y-10">
      <h1 className="text-3xl font-bold">הקורסים שלנו</h1>
      {SHELF_ORDER.map((shelf) => (
        <section key={shelf}>
          <h2 className="mb-4 text-xl font-semibold text-zinc-200">{SHELF_LABELS[shelf]}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {grouped[shelf].map((course) => (
              <CourseCard key={course.slug} course={course} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
