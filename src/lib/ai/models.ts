export type ChatTurn = { role: "user" | "assistant"; content: string };

export type TextGen = (opts: { system: string; turns: ChatTurn[] }) => Promise<string>;

export type Classify = (opts: {
  system: string;
  message: string;
  labels: readonly string[];
}) => Promise<string>;

export type RoleModels = { tutor: string; examiner: string; router: string };

const DEFAULTS: RoleModels = {
  tutor: "claude-sonnet-5",
  examiner: "claude-sonnet-5",
  router: "claude-haiku-4-5",
};

export function resolveModels(env: Record<string, string | undefined>): RoleModels {
  const models: RoleModels = {
    tutor: env.TUTOR_MODEL ?? DEFAULTS.tutor,
    examiner: env.EXAMINER_MODEL ?? DEFAULTS.examiner,
    router: env.ROUTER_MODEL ?? DEFAULTS.router,
  };
  for (const [role, id] of Object.entries(models)) {
    if (id.startsWith("claude-fable")) {
      throw new Error(`Fable is not allowed in the app API (role: ${role}) — owner rule`);
    }
  }
  return models;
}
