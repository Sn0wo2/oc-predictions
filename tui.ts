import { predictions, settings } from "./rpc.ts"
import type { Plugin } from "@opencode/plugin/tui"

export default {
  id: predictions.id,
  setup(ctx) {
    const { toast } = ctx.ui
    const rpc = ctx.client.rpc(predictions)
    const request = () => ({ location: ctx.location ?? ctx.data.location.default() })
    const [legacy] = ctx.storage.store("preferences", {
      initial: settings.parse({ auto: ctx.options.auto === true }),
    })
    let initial = true
    async function load() {
      const value = await rpc.settings(initial ? { initial: settings.parse({ ...legacy }) } : {}, request())
      initial = false
      return value
    }
    let clear: (() => void) | undefined
    let accept: (() => boolean) | undefined
    let pending: ReturnType<typeof setTimeout> | undefined
    let version = 0
    let active = false
    const suggestions = new Map<string, string>()
    function schedule(automatic: boolean, suggestion?: string) {
      const route = ctx.ui.router.current()
      if (route.type !== "session") {
        if (!automatic) toast.show({ message: "Open a completed session first." })
        return
      }
      const sessionID = route.sessionID
      const current = () => {
        const r = ctx.ui.router.current()
        return r.type === "session" && r.sessionID === sessionID
      }
      if (pending) clearTimeout(pending)
      let retries = 10
      const ready = async () => {
        if (!current()) return
        const editor = ctx.renderer.currentFocusedEditor
        const busy = ctx.data.session.status(sessionID) !== "idle"
        if ((busy || !editor) && retries-- > 0) {
          pending = setTimeout(ready, 100)
          return
        }
        if (
          busy ||
          !editor ||
          !("placeholder" in editor) ||
          !("role" in editor.traits) ||
          editor.traits.role !== "prompt" ||
          editor.traits.status === "SHELL"
        ) {
          if (!automatic) toast.show({ message: "Focus the session prompt after the reply finishes." })
          return
        }
        const ticket = ++version
        const latestTurn = () => ctx.data.session.message.list(sessionID).findLast((m) => m.type === "assistant")?.id
        const turn = latestTurn()
        clear?.()
        const original = editor.placeholder
        let display = ""
        let animation: ReturnType<typeof setInterval> | undefined
        const render = () => {
          const visible =
            current() &&
            ctx.renderer.currentFocusedEditor === editor &&
            !editor.plainText &&
            editor.traits.status !== "SHELL" &&
            !editor.traits.capture?.includes("submit")
          const value = suggestions.get(sessionID)
          const next = visible ? (active ? "Predicting..." : value ? value + "  · Tab" : "") : ""
          if (next) editor.placeholder = next
          else if (display && editor.placeholder === display) editor.placeholder = original
          display = next
          accept =
            visible && value && !active
              ? () => {
                  if (
                    !current() ||
                    ctx.renderer.currentFocusedEditor !== editor ||
                    editor.plainText ||
                    editor.placeholder !== display
                  )
                    return false
                  editor.insertText(value)
                  return true
                }
              : undefined
        }
        clear = () => {
          clearInterval(animation)
          editor.editBuffer.off("content-changed", render)
          editor.off("focus", render)
          editor.off("blur", render)
          editor.off("traits-changed", render)
          if (display && editor.placeholder === display) editor.placeholder = original
          active = false
          clear = accept = undefined
        }
        editor.editBuffer.on("content-changed", render)
        editor.on("focus", render)
        editor.on("blur", render)
        editor.on("traits-changed", render)
        render()
        const save = (suggestion: string) => {
          suggestions.set(sessionID, suggestion)
          if (suggestions.size > 32) suggestions.delete(suggestions.keys().next().value!)
        }
        try {
          if (suggestion) return save(suggestion)
          if (!(await load()).auto && automatic) return
          if (ticket !== version || !current()) return
          active = true
          render()
          animation = setInterval(() => {
            if (!display || editor.placeholder !== display) return
            display = display === "Predicting..." ? "Predicting." : display + "."
            editor.placeholder = display
          }, 400)
          const result = await rpc.predict({ sessionID, turn, automatic }, request())
          if (ticket !== version || !current() || latestTurn() !== turn) return
          if (result.error) toast.show({ message: result.error, variant: "warning" })
          else if (result.suggestion) save(result.suggestion)
          else if (!automatic) toast.show({ message: "No suggestion for this turn." })
        } catch {
          if (ticket === version) toast.show({ message: "Prediction service unavailable.", variant: "warning" })
        } finally {
          clearInterval(animation)
          if (ticket === version) {
            active = false
            render()
          }
        }
      }
      pending = setTimeout(ready, 80)
    }
    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "predictions.menu",
          title: "Predict",
          palette: true,
          run: async () => {
            const route = ctx.ui.router.current()
            if (route.type !== "session") return toast.show({ message: "Open a session first." })
            await load()
            await rpc.configure({ sessionID: route.sessionID }, request())
          },
        },
        { bind: "ctrl+alt+p", run: () => schedule(false) },
      ],
    }))
    ctx.keymap.layer(() => ({
      priority: 100,
      commands: [
        {
          bind: "tab",
          enabled: () => !!accept,
          run: () => {
            if (!accept?.()) return false
          },
        },
        {
          bind: "escape",
          enabled: () => !!clear && (!!accept || (active && !ctx.renderer.currentFocusedEditor?.plainText)),
          run: () => {
            if (!clear || (!accept && !active)) return false
            version++
            const route = ctx.ui.router.current()
            if (route.type === "session") suggestions.delete(route.sessionID)
            clear()
          },
        },
      ],
    }))
    let preview: { id: string; sessionID: string; text: string } | undefined
    const created = ctx.data.on("form.created", ({ data: { form } }) => {
      const field = form.fields[0]
      if (form.title === "Predict" && field.type === "string" && field.key === "predictSuggestion" && field.default)
        preview = { id: form.id, sessionID: form.sessionID, text: field.default }
    })
    const closed = ({ data }: { data: { id: string } }) => {
      if (!preview || preview.id !== data.id) return
      const route = ctx.ui.router.current()
      if (route.type === "session" && route.sessionID === preview.sessionID) schedule(false, preview.text)
      preview = undefined
    }
    const replied = ctx.data.on("form.replied", closed)
    const cancelled = ctx.data.on("form.cancelled", closed)
    const unsubscribe = ctx.data.on("session.execution.succeeded", (event) => {
      const current = ctx.ui.router.current()
      if (current.type === "session" && current.sessionID === event.data.sessionID) {
        schedule(true)
      }
    })
    return () => {
      if (pending) clearTimeout(pending)
      version++
      created()
      replied()
      cancelled()
      unsubscribe()
      clear?.()
    }
  },
} satisfies Plugin.Definition
