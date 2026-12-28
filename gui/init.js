const plugin = require("@opencode/plugin")
module.exports = plugin.defineWindow((ctx) => {
	const composer = ctx.GetService("Composer")
	const sessions = ctx.GetService("Sessions")
	const server = ctx.GetService("Server")
	const toast = ctx.GetService("Toast")
	let revision = 0
	let loading = false
	/** @type {Map<string, string>} */
	const saved = new Map()
	/** @param {NonNullable<ReturnType<typeof sessions.Routed>>} s */
	const key = (s) => s.serverId + "/" + s.id
	const empty = () => !composer.Text() && !composer.Composing()
	function render() {
		const s = sessions.Routed()
		const text = s ? saved.get(key(s)) : undefined
		if (!s || !composer.Active() || !empty() || (!loading && !text)) {
			composer.ClearGhostText()
			return
		}
		composer.SetGhostText(loading ? "Predicting..." : text, { kind: loading ? "status" : "suggestion" })
	}
	async function request(automatic = true) {
		const s = sessions.Routed()
		if (!s) return
		const version = ++revision
		const location = { server: s.serverId, directory: s.directory }
		saved.delete(key(s))
		render()
		try {
			if (automatic) {
				const enabled = await server.RpcAsync("codex-predictions", "settings", {}, location)
				const preferences = /** @type {{output?: {auto?: boolean}} | undefined} */ (enabled.json)
				if (version !== revision || !preferences?.output?.auto) return
			}
			loading = true
			render()
			const response = await server.RpcAsync(
				"codex-predictions",
				"predict",
				{ sessionID: s.id, automatic },
				location,
			)
			if (version !== revision) return
			const prediction = /** @type {{output?: {error?: string, suggestion?: string | null}} | undefined} */ (
				response.json
			)
			const result = prediction?.output
			if (!response.ok || result?.error) toast.Show({ title: result?.error || "Prediction service unavailable" })
			else if (result?.suggestion) {
				saved.set(key(s), result.suggestion)
				if (saved.size > 32) {
					const oldest = saved.keys().next()
					if (!oldest.done) saved.delete(oldest.value)
				}
			}
		} catch {
			toast.Show({ title: "Prediction service unavailable" })
		} finally {
			if (version === revision) {
				loading = false
				render()
			}
		}
	}
	composer.TextChanged.Connect(render)
	composer.FocusChanged.Connect(render)
	sessions.RoutedChanged.Connect(() => {
		revision++
		loading = false
		render()
	})
	server.OnEvent("rpc.codex-predictions.requested").Connect((event) => {
		const s = sessions.Routed()
		const data = /** @type {{sessionID: string}} */ (event.data)
		if (s && event.serverId === s.serverId && data.sessionID === s.id) void request(false)
	})
	server.OnEvent("session.execution.succeeded").Connect((event) => {
		const s = sessions.Routed()
		const data = /** @type {{sessionID: string}} */ (event.data)
		if (s && event.serverId === s.serverId && data.sessionID === s.id) void request()
	})
	ctx.AddCommand({
		id: "accept",
		title: "Accept prediction",
		hidden: true,
		bind: "tab",
		editable: true,
		requiresSession: true,
		enabled: () => {
			const s = sessions.Routed()
			return !!s && !loading && !composer.Picker() && composer.Focused() && empty() && saved.has(key(s))
		},
		run: () => {
			const s = sessions.Routed()
			const text = s ? saved.get(key(s)) : undefined
			if (!text || !empty() || composer.Picker()) return false
			composer.SetText(text)
		},
	})
})
