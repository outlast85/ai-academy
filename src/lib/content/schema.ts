import { z } from "zod";

export const mcqSchema = z
  .object({
    stem: z.string().min(1),
    options: z.array(z.string().min(1)).min(3).max(5),
    correctIndex: z.number().int().min(0),
    why: z.string().min(1),
  })
  .refine((m) => m.correctIndex < m.options.length, {
    message: "correctIndex out of range",
  });

// Hands-on work in a real external tool, gated on pasted-back evidence
// (spec: 2026-07-29-missions-engine-design.md; designs: 2026-07-28-mission-bank.md).
// `task` must spell out the exact evidence format (fenced block, named fields);
// `verificationNotes` is the verifier's fence — evidence is graded against it alone.
export const missionSchema = z.object({
  tool: z.string().min(1),
  task: z.string().min(1),
  evidencePrompt: z.string().min(1),
  verificationNotes: z.string().min(1),
});

export const conceptSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  teachingNotes: z.string().default(""),
  mcqs: z.array(mcqSchema).min(1),
  mission: missionSchema.optional(),
  media: z
    .object({
      type: z.enum(["diagram", "image", "video"]),
      src: z.string().min(1),
      alt: z.string().min(1),
    })
    .optional(),
});

export const unitSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  goal: z.string().min(1),
  estimatedMinutes: z.number().int().positive(),
  examPassThreshold: z.number().min(0).max(1).default(0.8),
  concepts: z.array(conceptSchema).min(1),
});

export const courseSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9-]+$/),
    title: z.object({ he: z.string().min(1), en: z.string().min(1) }),
    shelf: z.enum(["basics", "applied", "cert"]),
    status: z.enum(["live", "coming_soon"]),
    description: z.string().min(1),
    estimatedHours: z.number().positive(),
    // Course intro video (Hebrew, ~3 min) — a /public path, shown on the course page.
    introVideo: z.string().min(1).optional(),
    units: z.array(unitSchema).default([]),
  })
  .refine((c) => !(c.status === "live" && c.units.length === 0), {
    message: "live course must have at least one unit",
  });

export type Mcq = z.infer<typeof mcqSchema>;
export type Mission = z.infer<typeof missionSchema>;
export type Concept = z.infer<typeof conceptSchema>;
export type Unit = z.infer<typeof unitSchema>;
export type Course = z.infer<typeof courseSchema>;
export type Shelf = Course["shelf"];
export type CourseStatus = Course["status"];
