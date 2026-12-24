import { a as __toESM } from "./rolldown-runtime-8HltpAfk.js";
import { c as require_react, o as AnimatePresence, s as require_jsx_runtime, t as motion } from "./vendor_motion-DO-NF-vv.js";
import { h as SlidersHorizontal, p as X, y as Headphones } from "./index-DnLAe_24.js";
// src/components/EffectsModal.tsx
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
var import_jsx_runtime = require_jsx_runtime();
var EFFECTS = [
	{
		id: "original",
		title: "Original · Studio Master",
		desc: "Multi-band Clarity EQ (75Hz +3.5dB, vokal 8kHz +2dB) + Limiter halus agar lantang dan jernih."
	},
	{
		id: "sped_up",
		title: "Sped Up · 1.22x Viral",
		desc: "Kecepatan 1.22x dengan pitch naik natural + punchy bass agar ketukan drum tetap padat."
	},
	{
		id: "slowed_reverb",
		title: "Slowed + Cathedral Reverb",
		desc: "Kecepatan 0.85x dengan gema stereo hangat 2.2 detik & filter lembut untuk suasana dalam."
	},
	{
		id: "bass_boost",
		title: "Bass Boost · Jedag-Jedug",
		desc: "Filter Sub-Bass 65Hz (+7dB) dengan proteksi anti-clipping khusus DJ remix & jedag-jedug."
	}
];
function EffectsModal({ open, onClose, effect, onSelectEffect, deviceStatus, onToggleEightD, onToggleTwsDemo }) {
	import_react.useEffect(() => {
		if (!open) return;
		const handleKeyDown = (e) => {
			if (e.key === "Escape") onClose();
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [open, onClose]);
	return /* @__PURE__ */ import_jsx_runtime.jsx(AnimatePresence, { children: open && /* @__PURE__ */ import_jsx_runtime.jsx(motion.div, {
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
		"aria-label": "Pengaturan Efek Suara",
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
			className: "w-full max-w-md max-h-[88dvh] overflow-y-auto no-scrollbar bg-[#0E0E13] border-t sm:border border-white/[0.06] rounded-t-[30px] sm:rounded-[30px] p-5 pt-3 space-y-4",
			children: [
				/* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "flex justify-center pb-1",
					children: /* @__PURE__ */ import_jsx_runtime.jsx("span", {
						className: "w-10 h-1 rounded-full bg-white/25",
						"aria-hidden": "true"
					})
				}),
				/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "flex items-center justify-between",
					children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "flex items-center gap-2.5",
						children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", {
							className: "inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#15151B] text-[#F4F4F5] shrink-0",
							"aria-hidden": "true",
							children: /* @__PURE__ */ import_jsx_runtime.jsx(SlidersHorizontal, { size: 16 })
						}), /* @__PURE__ */ import_jsx_runtime.jsx("h2", {
							className: "text-lg font-bold tracking-[-0.025em] text-[#F4F4F5]",
							children: "Efek Suara"
						})]
					}), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
						type: "button",
						onClick: onClose,
						"aria-label": "Tutup pengaturan efek suara",
						className: "min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#15151B] active:scale-[0.96] transition-colors",
						children: /* @__PURE__ */ import_jsx_runtime.jsx(X, { size: 18 })
					})]
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "space-y-2",
					children: EFFECTS.map((item) => {
						const active = effect === item.id;
						return /* @__PURE__ */ import_jsx_runtime.jsxs("button", {
							type: "button",
							onClick: () => onSelectEffect(item.id),
							className: `w-full text-left p-3.5 rounded-xl transition-[transform,background-color,color] duration-150 active:scale-[0.97] ${active ? "bg-[#FFFFFF] text-[#000000]" : "bg-[#15151B] text-[#F4F4F5] hover:bg-[#1C1C24]"}`,
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("p", {
								className: "text-sm font-semibold tracking-[-0.02em]",
								children: item.title
							}), /* @__PURE__ */ import_jsx_runtime.jsx("p", {
								className: `text-xs mt-1 leading-relaxed ${active ? "text-[#27272A]" : "text-[#A1A1AA]"}`,
								children: item.desc
							})]
						}, item.id);
					})
				}),
				/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "pt-3 border-t border-white/[0.06] space-y-3",
					children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "flex items-center justify-between gap-3",
						children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "flex items-center gap-3 min-w-0",
							children: [/* @__PURE__ */ import_jsx_runtime.jsx(Headphones, {
								size: 20,
								className: deviceStatus.twsConnected ? "text-[#F4F4F5] shrink-0" : "text-[#71717A] shrink-0"
							}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
								className: "min-w-0",
								children: [/* @__PURE__ */ import_jsx_runtime.jsx("p", {
									className: "text-sm font-semibold tracking-[-0.02em] text-[#F4F4F5] truncate",
									children: "8D Spatial Audio"
								}), /* @__PURE__ */ import_jsx_runtime.jsx("p", {
									className: "text-xs text-[#A1A1AA] truncate",
									children: !deviceStatus.twsConnected ? "Terkunci · Hubungkan TWS atau headset" : deviceStatus.eightDActive ? "Aktif · Putaran nyaman anti-pusing" : "Perangkat siap · Ketuk untuk mengaktifkan"
								})]
							})]
						}), deviceStatus.twsConnected && /* @__PURE__ */ import_jsx_runtime.jsx("button", {
							type: "button",
							onClick: onToggleEightD,
							"aria-pressed": deviceStatus.eightDActive,
							"aria-label": "Aktifkan atau matikan 8D Spatial Audio",
							className: `px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-colors min-h-[36px] inline-flex items-center gap-1.5 active:scale-[0.96] ${deviceStatus.eightDActive ? "bg-[#FFFFFF] text-[#000000]" : "bg-[#15151B] text-[#E4E4E7]"}`,
							children: deviceStatus.eightDActive ? "Aktif" : "Mati"
						})]
					}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "flex items-center justify-between gap-2 text-xs",
						children: [/* @__PURE__ */ import_jsx_runtime.jsxs("span", {
							className: "text-[#A1A1AA] truncate",
							children: [
								"Perangkat:",
								" ",
								/* @__PURE__ */ import_jsx_runtime.jsx("span", {
									className: "text-[#F4F4F5] font-medium",
									children: deviceStatus.deviceLabel
								})
							]
						}), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
							type: "button",
							onClick: () => onToggleTwsDemo(!deviceStatus.twsConnected),
							className: "text-[11px] text-[#A1A1AA] hover:text-[#F4F4F5] underline underline-offset-2 shrink-0",
							children: deviceStatus.twsConnected ? "Reset Perangkat" : "Simulasi TWS"
						})]
					})]
				})
			]
		})
	}) });
}
export { EffectsModal };
