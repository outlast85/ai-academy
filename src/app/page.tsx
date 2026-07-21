import Link from "next/link";
import { loadCourses } from "@/lib/content/load";
import { CourseCard } from "@/components/CourseCard";
import { chalkTitle } from "@/lib/fonts";

export default function LandingPage() {
  const featured = loadCourses().filter((c) => c.status === "live").slice(0, 3);

  return (
    <div className="space-y-14">
      {/* the hero IS a chalkboard — the teacher wrote today's promise on it */}
      <section className="rounded-xl bg-gradient-to-b from-wood to-wood-dark p-3 shadow-2xl shadow-black/50">
        <div className="rounded-md bg-board bg-[radial-gradient(ellipse_at_30%_20%,rgba(255,255,255,0.045),transparent_55%),radial-gradient(ellipse_at_75%_80%,rgba(255,255,255,0.03),transparent_50%)] px-6 py-14 text-center sm:px-10">
          <h1 className={`${chalkTitle.className} text-6xl leading-tight sm:text-7xl`}>
            לומדים AI בעברית,
            <br />
            עם מורה פרטי שלא מוותר לכם
          </h1>
          <div className="mx-auto mt-2 h-1 w-40 rounded-full bg-chalk-yellow/85" />
          <p className="mx-auto mt-5 max-w-xl font-light text-chalk-dim">
            לא סרטונים. מורה AI שמלמד מושג אחד בכל פעם, בודק שהבנתם, וחוזר על מה ששכחתם —
            עד שאתם באמת יודעים.
          </p>
          <Link href="/catalog" className="mt-7 inline-block rounded bg-chalk-yellow px-6 py-3 font-bold text-board-deep">
            להתחיל ללמוד בחינם
          </Link>
        </div>
        <div className="relative mx-8 mt-1.5 h-2 rounded-b bg-wood-dark">
          <span className="absolute -top-1.5 right-14 h-1.5 w-11 -rotate-1 rounded-full bg-chalk" />
          <span className="absolute -top-1.5 right-32 h-1.5 w-9 rotate-2 rounded-full bg-chalk-yellow" />
        </div>
      </section>

      <section>
        <h2 className={`${chalkTitle.className} mb-4 text-3xl`}>קורסים פתוחים</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {featured.map((course) => (
            <CourseCard key={course.slug} course={course} />
          ))}
        </div>
      </section>
    </div>
  );
}
