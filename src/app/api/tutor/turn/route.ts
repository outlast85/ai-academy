import { auth, currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUser } from "@/lib/users";
import { getEnrolledSlugs } from "@/lib/enroll";
import { getCourse } from "@/lib/content/load";
import { resolveModels } from "@/lib/ai/models";
import { makeClassify, makeGen, makeStreamingGen } from "@/lib/ai/gen";
import { runTutorTurn, turnBodySchema } from "@/lib/tutor-turn";
import { persistTurn } from "@/lib/chat-session";
import { applyEffects } from "@/lib/progress";
import { dailyCap } from "@/lib/cap";
import { sseEncode } from "@/lib/sse";

export async function POST(req: Request) {
  const { userId: clerkId } = await auth();
  if (!clerkId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const clerkUser = await currentUser();
  const user = await getOrCreateUser(db, clerkId, clerkUser?.emailAddresses[0]?.emailAddress ?? "");

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  const parsed = turnBodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "bad_body" }, { status: 400 });

  const course = getCourse(parsed.data.slug);
  if (!course || course.status !== "live") {
    return NextResponse.json({ error: "course_not_found" }, { status: 404 });
  }
  const enrolled = (await getEnrolledSlugs(db, user.id)).includes(course.slug);
  if (!enrolled) return NextResponse.json({ error: "not_enrolled" }, { status: 403 });

  const models = resolveModels(process.env);
  const cap = dailyCap(process.env);
  const now = new Date();
  const body = parsed.data;

  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const send = (event: object) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(sseEncode(event)));
        } catch {
          closed = true;
        }
      };
      try {
        const deps = {
          gen: makeStreamingGen(models.tutor, (text) => send({ type: "delta", text })),
          classify: makeClassify(models.router),
          // Mission verifier: independent checker on the examiner model,
          // NON-streaming — its raw PASS/FAIL reply is not student-facing.
          verifierGen: makeGen(models.examiner),
        };
        const outcome = await runTutorTurn({ deps, db, user, course, body, now, cap });

        if (outcome.kind === "capped") {
          send({ type: "done", replies: [outcome.message], phase: "capped" });
        } else if (outcome.kind === "course_done") {
          send({ type: "done", replies: [], phase: "course_done" });
        } else if (outcome.kind === "noop") {
          send({ type: "done", replies: [], phase: "noop" });
        } else {
          // Persist ONLY after the engine succeeded: a failed model call must
          // cost nothing (no history row, no cap tick, no state change).
          await db.$transaction(async (tx) => {
            await persistTurn(
              tx,
              outcome.sessionId,
              outcome.userMessage,
              outcome.result.replies,
              outcome.result.state,
              now,
            );
            await applyEffects(tx, user.id, course.slug, outcome.result.effects, now);
          });
          send({ type: "done", replies: outcome.result.replies, phase: outcome.result.state.phase });
        }
      } catch (err) {
        console.error("tutor turn failed", err);
        send({ type: "error", message: "משהו השתבש. נסו שוב." });
      } finally {
        if (!closed) {
          try {
            controller.close();
          } catch {
            /* canceled */
          }
        }
      }
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
