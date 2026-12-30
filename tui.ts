import type { Plugin } from "@opencode/plugin/tui"

import { predictions, settings } from "./rpc.ts"

export default {
	id: predictions.id,
	setup(ctx) {
		const { toast } = ctx.ui
		const prompt = (
			ctx.ui as typeof ctx.ui & {
				prompt?: {
					status?: (session: string, text: string) => Promise<void>
					suggest: (session: string, text: string) => Promise<void>
				}
			}
		).prompt
		const native = prompt?.suggest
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
		function schedule(automatic: boolean) {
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
			const deadline = Date.now() + 10_000
			const ready = async () => {
				if (ticket !== version || !current()) return
				const editor = native ? undefined : ctx.renderer.currentFocusedEditor
				const busy = ctx.data.session.status(sessionID) !== "idle"
				if ((busy || (!native && !editor)) && Date.now() < deadline) {
					pending = setTimeout(() => void ready(), 100)
					return
				}
				if (busy) {
					if (!automatic) toast.show({ message: "Wait for the reply to finish." })
					return
				}
				let value: string | undefined
				let animation: ReturnType<typeof setInterval> | undefined
				let status = ""
				let render: () => void
				let dispose: () => void
				if (native) {
					render = () => {
						if (!current()) return
						if (status) void prompt?.status?.(sessionID, status)
						else if (value) void native(sessionID, value)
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
							editor.traits.status !== "SHELL" &&
							!editor.traits.capture?.includes("submit")

						const next = visible ? status || (value ? value + "  · Tab" : "") : ""
						if (next) editor.placeholder = next
						else if (display && editor.placeholder === display) editor.placeholder = original
						display = next
						accept =
							visible && !editor.plainText && value && !active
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
					if (automatic && !(await load()).auto) return
					if (ticket !== version || !current()) return
					active = true
					status = "Predicting..."
					render()
					if (!native || prompt?.status)
						animation = setInterval(() => {
							if (ticket !== version || !current()) {
								clearInterval(animation)
								return
							}
							status = status === "Predicting..." ? "Predicting." : status + "."
							render()
						}, 400)
					const result = await rpc.predict({ sessionID, automatic }, request())
					if (ticket !== version || !current()) return
					if (result.error) toast.show({ message: result.error, variant: "warning" })
					else if (result.suggestion) value = result.suggestion
					else if (automatic) status = "No suggestion."
					else toast.show({ message: "No suggestion for this turn." })
				} catch {
					if (ticket === version)
						toast.show({ message: "Prediction service unavailable.", variant: "warning" })
				} finally {
					clearInterval(animation)
					if (ticket === version) {
						active = false
						if (value && current()) {
							status = ""
							render()
						} else if (status === "No suggestion." && current() && (!native || prompt?.status)) {
							render()
							pending = setTimeout(() => {
								if (ticket === version) clear?.()
							}, 1200)
						} else clear?.()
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
					title: "Prediction settings",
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
					enabled: () =>
						!!accept ||
						(!native &&
							active &&
							!!ctx.renderer.currentFocusedEditor &&
							!ctx.renderer.currentFocusedEditor.plainText),
					run: () => {
						return active || accept?.() ? undefined : false
					},
				},
				{
					bind: "escape",
					enabled: () => {
						if (!clear || (!accept && !active)) return false
						if (!native) return !!accept || !ctx.renderer.currentFocusedEditor?.plainText
						const route = ctx.ui.router.current()
						return route.type === "session" && route.sessionID === target
					},
					run: () => {
						if (!clear || (!accept && !active)) return false
						version++
						return clear()
					},
				},
			],
		}))
		const requested = rpc.events.on("requested", ({ data }) => {
			const route = ctx.ui.router.current()
			if (route.type === "session" && route.sessionID === data.sessionID) schedule(false)
		})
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
			requested()
			started()
			unsubscribe()
			clear?.()
		}
	},
} satisfies Plugin.Definition
