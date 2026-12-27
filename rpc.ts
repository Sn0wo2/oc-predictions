import { Rpc } from "@opencode/plugin/rpc"
import { z } from "zod"

export const settings = z.object({
  auto: z.boolean().default(false),
  mode: z.enum(["auto", "session", "standard", "codex"]).default("auto"),
  context: z.enum(["latest", "recent"]).default("recent"),
  model: z
    .string()
    .regex(/^$|^[^/]+\/.+$/)
    .default(""),
  prompt: z.string().default(""),
})
const target = z.object({ sessionID: z.string().min(1) })
export const predictions = Rpc.define({
  id: "codex-predictions",
  events: {},
  methods: {
    settings: {
      input: z.object({
        initial: settings.optional(),
        patch: z
          .object({
            auto: z.boolean().optional(),
            mode: settings.shape.mode.unwrap().optional(),
            context: settings.shape.context.unwrap().optional(),
            model: settings.shape.model.unwrap().optional(),
            prompt: z.string().optional(),
          })
          .optional(),
      }),
      output: settings,
    },
    configure: { input: target, output: z.boolean() },
    predict: {
      input: target.extend({ automatic: z.boolean().optional(), turn: z.string().optional() }),
      output: z.object({
        suggestion: z.string().nullable(),
        usage: z.string(),
        error: z.string().optional(),
      }),
    },
  },
})

export const defaultPrompt =
  "Predict the single message the user is most likely to type next. Match their language, tone and brevity. Prefer a concrete follow-up already implied by the conversation. If the task is complete, several next steps are equally likely, or the answer depends on a choice only the user can make, return no suggestion."
