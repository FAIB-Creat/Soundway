import { a as __toESM } from "./rolldown-runtime-8HltpAfk.js";
import { c as require_react, o as AnimatePresence, s as require_jsx_runtime, t as motion } from "./vendor_motion-DO-NF-vv.js";
import { _ as Plus, f as getEffectLabel, p as X, x as Check } from "./index-DnLAe_24.js";
// src/components/AddToPlaylistModal.tsx
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
var import_jsx_runtime = require_jsx_runtime();
function AddToPlaylistModal({ track, activeEffect, playlists, onClose, onAddTrack, onCreateAndAdd }) {
	const [newName, setNewName] = import_react.useState("");
	import_react.useEffect(() => {
		if (!track) return;
		const handleKeyDown = (e) => {
			if (e.key === "Escape") onClose();
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [track, onClose]);
	const handleQuickCreate = (e) => {
		e.preventDefault();
		if (!track || !newName.trim()) return;
		onCreateAndAdd(newName.trim(), track, activeEffect);
		setNewName("");
		onClose();
	};
	return /* @__PURE__ */ import_jsx_runtime.jsx(AnimatePresence, { children: track && /* @__PURE__ */ import_jsx_runtime.jsx(motion.div, {
		initial: { opacity: 0 },
		animate: { opacity: 1 },
		exit: { opacity: 0 },
		transition: {
			duration: .2,
			ease: [
				.22,
				1,
				.36,
				1
			]
		},
		onClick: (e) => {
			if (e.target === e.currentTarget) onClose();
		},
		className: "fixed inset-0 z-[80] bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4",
		role: "dialog",
		"aria-modal": "true",
		"aria-label": "Simpan ke Playlist",
		children: /* @__PURE__ */ import_jsx_runtime.jsxs(motion.div, {
			initial: { transform: "translate3d(0, 100%, 0)" },
			animate: { transform: "translate3d(0, 0, 0)" },
			exit: { transform: "translate3d(0, 100%, 0)" },
			transition: {
				duration: .24,
				ease: [
					.22,
					1,
					.36,
					1
				]
			},
			style: { willChange: "transform" },
			className: "w-full max-w-md bg-[#0E0E13] border-t sm:border border-white/[0.06] rounded-t-[30px] sm:rounded-[30px] p-5 pt-3 space-y-4",
			children: [
				/* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "flex justify-center pb-1",
					children: /* @__PURE__ */ import_jsx_runtime.jsx("span", {
						className: "w-10 h-1 rounded-full bg-white/25",
						"aria-hidden": "true"
					})
				}),
				/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "flex items-center justify-between gap-2",
					children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "min-w-0",
						children: [/* @__PURE__ */ import_jsx_runtime.jsx("h2", {
							className: "text-lg font-bold tracking-[-0.025em] text-[#F4F4F5]",
							children: "Simpan ke Playlist"
						}), /* @__PURE__ */ import_jsx_runtime.jsxs("p", {
							className: "text-xs text-[#A1A1AA] truncate",
							children: [
								track.title,
								" · Efek: ",
								getEffectLabel(activeEffect)
							]
						})]
					}), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
						type: "button",
						onClick: onClose,
						"aria-label": "Tutup dialog simpan playlist",
						className: "min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#15151B] shrink-0 active:scale-[0.96] transition-colors",
						children: /* @__PURE__ */ import_jsx_runtime.jsx(X, { size: 18 })
					})]
				}),
				/* @__PURE__ */ import_jsx_runtime.jsxs("form", {
					onSubmit: handleQuickCreate,
					className: "flex gap-2",
					children: [/* @__PURE__ */ import_jsx_runtime.jsx("input", {
						type: "text",
						maxLength: 80,
						value: newName,
						onChange: (e) => setNewName(e.target.value),
						placeholder: "Buat playlist baru...",
						"aria-label": "Nama playlist baru",
						className: "flex-1 h-11 px-3.5 rounded-xl bg-[#15151B] border border-transparent focus:border-[var(--accent-border)] text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none transition-colors"
					}), /* @__PURE__ */ import_jsx_runtime.jsxs("button", {
						type: "submit",
						disabled: !newName.trim(),
						className: "px-4 h-11 rounded-xl bg-[#FFFFFF] text-[#000000] text-xs font-semibold flex items-center gap-1 disabled:opacity-40 active:scale-[0.96] transition-transform",
						children: [/* @__PURE__ */ import_jsx_runtime.jsx(Plus, { size: 15 }), /* @__PURE__ */ import_jsx_runtime.jsx("span", { children: "Buat" })]
					})]
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "divide-y divide-white/[0.06] max-h-60 overflow-y-auto no-scrollbar",
					children: playlists.length === 0 ? /* @__PURE__ */ import_jsx_runtime.jsx("p", {
						className: "text-xs text-[#71717A] py-4 text-center",
						children: "Belum ada playlist. Ketik nama di atas untuk membuat dan langsung menyimpan lagu ini."
					}) : playlists.map((pl) => {
						const alreadySaved = pl.tracks.some((t) => t.track.id === track.id);
						return /* @__PURE__ */ import_jsx_runtime.jsxs("button", {
							type: "button",
							onClick: () => {
								onAddTrack(pl.id, track, activeEffect);
								onClose();
							},
							className: "w-full flex items-center justify-between px-1 py-3 hover:bg-[#15151B] text-left transition-colors min-h-[48px] active:scale-[0.98]",
							children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
								className: "min-w-0",
								children: [/* @__PURE__ */ import_jsx_runtime.jsx("p", {
									className: "text-sm font-medium text-[#F4F4F5] truncate",
									children: pl.name
								}), /* @__PURE__ */ import_jsx_runtime.jsxs("p", {
									className: "text-xs text-[#71717A] tabular-nums",
									children: [pl.tracks.length, " lagu"]
								})]
							}), alreadySaved ? /* @__PURE__ */ import_jsx_runtime.jsx(Check, {
								size: 16,
								className: "text-[#F4F4F5] shrink-0"
							}) : /* @__PURE__ */ import_jsx_runtime.jsx(Plus, {
								size: 16,
								className: "text-[#A1A1AA] shrink-0"
							})]
						}, pl.id);
					})
				})
			]
		})
	}) });
}
export { AddToPlaylistModal };
