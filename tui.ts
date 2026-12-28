import type { Plugin } from "@opencode/plugin/tui"

import { predictions, settings } from "./rpc.ts"

export default {
	id: predictions.id,
	setup(ctx) {
		const { toast } = ctx.ui
		const native = (
			ctx.ui as typeof ctx.ui & {
				prompt?: { suggest: (session: string, text: string) => Promise<void> }
			}
		).prompt?.suggest
		const rpc = ctx.client.rpc(predictions)
		const request = () => ({ location: ctx.location ?? ctx.data.location.default() })
		const [legacy] = ctx.storage.store("preferences", {
			initial: settings.parse({ auto: ctx.options["auto"] === true }),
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
		let target: string | undefined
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
			clear?.()
			target = sessionID
			const ticket = ++version
			let retries = 10
			const ready = async () => {
				if (ticket !== version || !current()) return
				const editor = native ? undefined : ctx.renderer.currentFocusedEditor
				const busy = ctx.data.session.status(sessionID) !== "idle"
				if ((busy || (!native && !editor)) && retries-- > 0) {
					pending = setTimeout(() => void ready(), 100)
					return
				}
				if (busy) {
					if (!automatic) toast.show({ message: "Wait for the reply to finish." })
					return
				}
				let value = suggestion
				let animation: ReturnType<typeof setInterval> | undefined
				let render: () => void
				let dispose: () => void
				if (native) {
					render = () => {
						if (value && !active && current()) void native(sessionID, value)
					}
					dispose = () => void native(sessionID, "")
				} else if (
					editor &&
					"placeholder" in editor &&
					"role" in editor.traits &&
					editor.traits.role === "prompt" &&
					editor.traits.status !== "SHELL"
				) {
					const original = editor.placeholder
					let display = ""
					render = () => {
						const visible =
							current() &&
							ctx.renderer.currentFocusedEditor === editor &&
							!editor.plainText &&
							editor.traits.status !== "SHELL" &&
							!editor.traits.capture?.includes("submit")

						const next = visible ? (active ? "Predicting..." : value ? value + "  · Tab" : "") : ""
						if (next) editor.placeholder = next
						else if (display && editor.placeholder === display) editor.placeholder = original
						display = next
						if (active && !animation)
							animation = setInterval(() => {
								if (!display || editor.placeholder !== display) return
								display = display === "Predicting..." ? "Predicting." : display + "."
								editor.placeholder = display
							}, 400)
						accept =
							visible && value && !active
								? () => {
										if (
											!value ||
											!current() ||
											ctx.renderer.currentFocusedEditor !== editor ||
											editor.plainText ||
											editor.placeholder !== display
										)
											return false
										editor.insertText(value)
										clear?.()
										return true
									}
								: undefined
					}
					dispose = () => {
						editor.editBuffer.off("content-changed", render)
						editor.off("focus", render)
						editor.off("blur", render)
						editor.off("traits-changed", render)
						if (display && editor.placeholder === display) editor.placeholder = original
					}
					editor.editBuffer.on("content-changed", render)
					editor.on("focus", render)
					editor.on("blur", render)
					editor.on("traits-changed", render)
				} else {
					if (!automatic) toast.show({ message: "Focus the session prompt after the reply finishes." })
					return
				}
				clear = () => {
					clearInterval(animation)
					dispose()
					active = false
					clear = accept = undefined
				}
				try {
					if (suggestion) return
					if (!(await load()).auto && automatic) return
					if (ticket !== version || !current()) return
					active = true
					render()
					const result = await rpc.predict({ sessionID, automatic }, request())
					if (ticket !== version || !current()) return
					if (result.error) toast.show({ message: result.error, variant: "warning" })
					else if (result.suggestion) value = result.suggestion
					else if (!automatic) toast.show({ message: "No suggestion for this turn." })
				} catch {
					if (ticket === version)
						toast.show({ message: "Prediction service unavailable.", variant: "warning" })
				} finally {
					clearInterval(animation)
					if (ticket === version) {
						active = false
						animation = undefined
						if (value && current()) render()
						else clear?.()
					}
				}
			}
			pending = setTimeout(() => void ready(), 80)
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
						return accept?.() ? undefined : false
					},
				},
				{
					bind: "escape",
					enabled: () =>
						!native && !!clear && (!!accept || (active && !ctx.renderer.currentFocusedEditor?.plainText)),
					run: () => {
						if (!clear || (!accept && !active)) return false
						version++
						return clear()
					},
				},
			],
		}))
		let preview: { id: string; sessionID: string; text: string } | undefined
		const created = ctx.data.on("form.created", ({ data: { form } }) => {
			const field = form.fields[0]
			if (
				form.title === "Predict" &&
				field.type === "string" &&
				field.key === "predictSuggestion" &&
				field.default
			)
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
		const started = ctx.data.on("session.execution.started", (event) => {
			if (event.data.sessionID !== target) return
			if (pending) clearTimeout(pending)
			version++
			clear?.()
		})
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
			started()
			unsubscribe()
			clear?.()
		}
	},
} satisfies Plugin.Definition
