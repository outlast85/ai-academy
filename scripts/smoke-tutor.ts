/* Real-model smoke test: npm run smoke:tutor
   Verifies keys + prompts against the live API. Never runs in CI/vitest. */
import { getCourse } from "../src/lib/content/load";
import { resolveModels } from "../src/lib/ai/models";
import { makeClassify, makeGen } from "../src/lib/ai/gen";
import { startTurn, studentTurn } from "../src/lib/engine/tutor";
import { initialState } from "../src/lib/engine/state";

try {
  process.loadEnvFile(".env.local");
} catch {
  console.log("SKIP: no .env.local");
  process.exit(0);
}

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("SKIP: no ANTHROPIC_API_KEY in .env.local");
    return;
  }
  const models = resolveModels(process.env);
  const course = getCourse("build-ai-agents");
  if (!course || course.units.length === 0) throw new Error("agents course missing");

  const ctx = {
    courseTitle: course.title.he,
    courseSlug: course.slug,
    certPrep: false,
    unit: course.units[0],
    studentBackground: "בעל מסעדה לשעבר שעבר לעולם ה-AI",
  };
  const deps = { gen: makeGen(models.tutor), classify: makeClassify(models.router) };

  console.log("=== startTurn (real tutor teach) ===");
  const first = await startTurn(deps, ctx, initialState());
  console.log(first.replies[0]);

  console.log("\n=== studentTurn: free-text question (real router + tutor) ===");
  const second = await studentTurn(deps, ctx, first.state, "רגע, מה ההבדל בין זה לצ'אט רגיל?");
  console.log(second.replies.join("\n---\n"));

  console.log("\nSMOKE OK — models:", JSON.stringify(models));
}

main().catch((e) => {
  console.error("SMOKE FAILED:", e);
  process.exit(1);
});
