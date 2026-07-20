import Link from "next/link";
import { loadCourses } from "@/lib/content/load";
import { CourseCard } from "@/components/CourseCard";

export default function LandingPage() {
  const featured = loadCourses().filter((c) => c.status === "live").slice(0, 3);

  return (
    <div className="space-y-14">
      <section className="py-10 text-center">
        <h1 className="text-4xl font-bold leading-tight sm:text-5xl">
          לומדים AI בעברית,
          <br />
          עם מורה פרטי שלא מוותר לכם
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-zinc-300">
          לא סרטונים. מורה AI שמלמד מושג אחד בכל פעם, בודק שהבנתם, וחוזר על מה ששכחתם —
          עד שאתם באמת יודעים.
        </p>
        <Link href="/catalog" className="mt-6 inline-block rounded-lg bg-white px-6 py-3 font-semibold text-zinc-900">
          להתחיל ללמוד בחינם
        </Link>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold">קורסים פתוחים</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {featured.map((course) => (
            <CourseCard key={course.slug} course={course} />
          ))}
        </div>
      </section>
    </div>
  );
}
