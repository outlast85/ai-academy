// Next.js 16 renamed the `middleware` file convention to `proxy`
// (middleware.ts is deprecated — see node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md).
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isProtected = createRouteMatcher([
  "/dashboard(.*)",
  "/learn(.*)",
  "/api/enroll(.*)",
  "/api/notify(.*)",
  "/api/tutor(.*)",
]);

export default clerkMiddleware(async (auth, req) => {
  if (isProtected(req)) await auth.protect();
});

export const config = {
  matcher: ["/((?!_next|.*\\..*).*)", "/(api|trpc)(.*)"],
};
