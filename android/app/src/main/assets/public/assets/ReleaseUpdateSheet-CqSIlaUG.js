import { a as __toESM } from "./rolldown-runtime-8HltpAfk.js";
import { c as require_react, n as useDragControls, o as AnimatePresence, s as require_jsx_runtime, t as motion } from "./vendor_motion-DO-NF-vv.js";
import { S as createLucideIcon, g as RefreshCw, r as CHANGELOG, t as downloadAndInstallReleaseApk, x as Check } from "./index-DnLAe_24.js";
/**
* @license lucide-react v0.546.0 - ISC
*
* This source code is licensed under the ISC license.
* See the LICENSE file in the root directory of this source tree.
*/
var Download = createLucideIcon("download", [
	["path", {
		d: "M12 15V3",
		key: "m9g1x1"
	}],
	["path", {
		d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",
		key: "ih7n3h"
	}],
	["path", {
		d: "m7 10 5 5 5-5",
		key: "brsn70"
	}]
]);
// src/components/ReleaseUpdateSheet.tsx
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
var import_jsx_runtime = require_jsx_runtime();
var SHEET_EASE = [
	.22,
	1,
	.36,
	1
];
function ReleaseUpdateSheet({ open, mode, availableRelease, isChecking, checkStatus, onDeferUpdate, onClose, onRetryCheck }) {
	const dragControls = useDragControls();
	const [downloadProgress, setDownloadProgress] = import_react.useState(null);
	const [downloadError, setDownloadError] = import_react.useState(null);
	const downloadAbortRef = import_react.useRef(null);
	import_react.useEffect(() => {
		if (!open) {
			downloadAbortRef.current?.abort();
			downloadAbortRef.current = null;
			setDownloadProgress(null);
			setDownloadError(null);
		}
	}, [open]);
	import_react.useEffect(() => {
		if (!open) return;
		const handleKeyDown = (e) => {
			if (e.key === "Escape") onClose();
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [open, onClose]);
	const showUpdateView = mode === "update" && availableRelease !== null;
	const currentEntry = CHANGELOG[0];
	const handleStartInstall = async () => {
		if (!availableRelease || downloadProgress !== null) return;
		setDownloadError(null);
		setDownloadProgress(0);
		const controller = new AbortController();
		downloadAbortRef.current = controller;
		try {
			await downloadAndInstallReleaseApk({
				release: availableRelease,
				onProgress: (pct) => setDownloadProgress(pct),
				signal: controller.signal
			});
			window.setTimeout(() => {
				setDownloadProgress(null);
			}, 1200);
		} catch (err) {
			if (err instanceof DOMException && err.name === "AbortError") return;
			setDownloadProgress(null);
			setDownloadError("Unduhan gagal dimulai. Periksa koneksi lalu coba lagi.");
		}
	};
	return /* @__PURE__ */ import_jsx_runtime.jsx(AnimatePresence, { children: open && /* @__PURE__ */ import_jsx_runtime.jsx(motion.div, {
		initial: { opacity: 0 },
		animate: { opacity: 1 },
		exit: { opacity: 0 },
		transition: {
			duration: .22,
			ease: SHEET_EASE
		},
		onClick: showUpdateView ? onDeferUpdate : onClose,
		className: "fixed inset-0 z-[85] bg-black/80 flex items-end sm:items-center justify-center sm:p-4",
		role: "dialog",
		"aria-modal": "true",
		"aria-label": showUpdateView ? "Pembaruan Soundway Tersedia" : "Catatan Rilis Soundway",
		children: /* @__PURE__ */ import_jsx_runtime.jsxs(motion.div, {
			initial: { transform: "translate3d(0, 100%, 0)" },
			animate: { transform: "translate3d(0, 0, 0)" },
			exit: { transform: "translate3d(0, 100%, 0)" },
			transition: {
				duration: .24,
				ease: SHEET_EASE
			},
			drag: "y",
			dragControls,
			dragListener: false,
			dragConstraints: {
				top: 0,
				bottom: 280
			},
			dragElastic: {
				top: 0,
				bottom: .24
			},
			onDragEnd: (_, info) => {
				if (info.offset.y > 72 || info.velocity.y > 420) {
					if (showUpdateView) onDeferUpdate();
					else onClose();
				}
			},
			onClick: (e) => e.stopPropagation(),
			className: "w-full max-w-md max-h-[84dvh] rounded-t-[30px] sm:rounded-[30px] bg-[#0E0E13] border-t sm:border border-white/[0.06] flex flex-col overflow-hidden",
			children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				onPointerDown: (e) => {
					if (e.target?.closest("button")) return;
					dragControls.start(e);
				},
				className: "pt-3 pb-4 px-5 shrink-0 touch-none select-none cursor-grab active:cursor-grabbing border-b border-white/[0.08]",
				children: [/* @__PURE__ */ import_jsx_runtime.jsx("button", {
					type: "button",
					onClick: showUpdateView ? onDeferUpdate : onClose,
					"aria-label": "Tutup panel pembaruan",
					className: "w-full flex items-center justify-center pb-3 -mt-1 focus:outline-none",
					children: /* @__PURE__ */ import_jsx_runtime.jsx("span", { className: "w-10 h-1 rounded-full bg-white/25" })
				}), showUpdateView && availableRelease ? /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "space-y-1",
					children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "flex items-center gap-2 text-xs text-[#A1A1AA] font-mono tabular-nums",
						children: [
							/* @__PURE__ */ import_jsx_runtime.jsx("span", {
								className: "text-[#F4F4F5] font-semibold",
								children: availableRelease.tagName
							}),
							/* @__PURE__ */ import_jsx_runtime.jsx("span", {
								"aria-hidden": "true",
								children: "·"
							}),
							/* @__PURE__ */ import_jsx_runtime.jsxs("span", { children: ["Dari v", "4.6.6"] })
						]
					}), /* @__PURE__ */ import_jsx_runtime.jsx("h3", {
						className: "text-lg font-bold tracking-[-0.025em] text-[#F4F4F5]",
						children: "Pembaruan Soundway Tersedia"
					})]
				}) : /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "space-y-1",
					children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "flex items-center gap-2 text-xs text-[#A1A1AA] font-mono tabular-nums",
						children: [
							/* @__PURE__ */ import_jsx_runtime.jsx("span", { children: "Soundway" }),
							/* @__PURE__ */ import_jsx_runtime.jsx("span", {
								"aria-hidden": "true",
								children: "·"
							}),
							/* @__PURE__ */ import_jsx_runtime.jsxs("span", {
								className: "text-[#F4F4F5]",
								children: ["v", "4.6.6"]
							}),
							/* @__PURE__ */ import_jsx_runtime.jsx("span", {
								"aria-hidden": "true",
								children: "·"
							}),
							/* @__PURE__ */ import_jsx_runtime.jsx("span", { children: currentEntry?.date || "Desember 2026" })
						]
					}), /* @__PURE__ */ import_jsx_runtime.jsx("h3", {
						className: "text-lg font-bold tracking-[-0.025em] text-[#F4F4F5]",
						children: currentEntry?.title || "Catatan Rilis Soundway"
					})]
				})]
			}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "flex-1 overflow-y-auto px-5 py-4 space-y-5 no-scrollbar pb-[max(1.25rem,env(safe-area-inset-bottom))]",
				children: showUpdateView && availableRelease ? /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "rounded-xl bg-[#15151B] px-4 py-3.5 space-y-2.5",
						children: [/* @__PURE__ */ import_jsx_runtime.jsx("p", {
							className: "text-xs font-medium text-[#A1A1AA]",
							children: "Catatan Pembaruan"
						}), availableRelease.notes.length > 0 ? /* @__PURE__ */ import_jsx_runtime.jsx("ul", {
							className: "space-y-2 text-[13px] text-[#E4E4E7] leading-relaxed",
							children: availableRelease.notes.map((line, idx) => /* @__PURE__ */ import_jsx_runtime.jsxs("li", {
								className: "flex items-start gap-2.5",
								children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", {
									className: "w-1.5 h-1.5 rounded-full bg-[#F4F4F5]/70 mt-2 shrink-0",
									"aria-hidden": "true"
								}), /* @__PURE__ */ import_jsx_runtime.jsx("span", { children: line })]
							}, idx))
						}) : /* @__PURE__ */ import_jsx_runtime.jsx("p", {
							className: "text-[13px] text-[#E4E4E7] leading-relaxed",
							children: "Peningkatan performa audio, kestabilan streaming, serta perbaikan antarmuka terbaru."
						})]
					}),
					downloadProgress !== null && /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "rounded-xl bg-[#15151B] px-4 py-3.5 space-y-2",
						children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "flex items-center justify-between text-xs",
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", {
								className: "text-[#E4E4E7] font-medium",
								children: downloadProgress >= 100 ? "Menyiapkan pemasangan..." : "Mengunduh paket pembaruan..."
							}), /* @__PURE__ */ import_jsx_runtime.jsxs("span", {
								className: "font-mono tabular-nums text-[#F4F4F5] font-semibold",
								children: [downloadProgress, "%"]
							})]
						}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "w-full h-1.5 rounded-full bg-white/[0.1] overflow-hidden",
							children: /* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "h-full w-full origin-left rounded-full bg-[#F4F4F5] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
								style: { transform: `scaleX(${Math.max(.04, Math.min(1, downloadProgress / 100))})` }
							})
						})]
					}),
					downloadError && /* @__PURE__ */ import_jsx_runtime.jsx("p", {
						className: "text-xs text-rose-300 px-1",
						children: downloadError
					}),
					/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "grid grid-cols-5 gap-2.5 pt-1",
						children: [/* @__PURE__ */ import_jsx_runtime.jsx("button", {
							type: "button",
							onClick: onDeferUpdate,
							disabled: downloadProgress !== null && downloadProgress < 100,
							className: "col-span-2 min-h-[46px] rounded-xl bg-[#15151B] text-xs font-semibold text-[#D4D4D8] hover:text-[#F4F4F5] hover:bg-[#1C1C24] transition-colors disabled:opacity-45 active:scale-[0.96]",
							children: "Tunda"
						}), /* @__PURE__ */ import_jsx_runtime.jsxs("button", {
							type: "button",
							onClick: () => void handleStartInstall(),
							disabled: downloadProgress !== null,
							className: "col-span-3 min-h-[46px] rounded-xl bg-[#FFFFFF] text-[#000000] text-xs font-semibold hover:bg-[#F4F4F5] active:scale-[0.96] transition-transform flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap px-3",
							children: [/* @__PURE__ */ import_jsx_runtime.jsx(Download, {
								size: 15,
								"aria-hidden": "true"
							}), /* @__PURE__ */ import_jsx_runtime.jsx("span", { children: "Unduh & Pasang Sekarang" })]
						})]
					})
				] }) : /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "flex items-center justify-between gap-3 rounded-xl bg-[#15151B] px-4 py-3",
						children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "flex items-center gap-2.5 text-xs text-[#E4E4E7] min-w-0",
							children: [isChecking ? /* @__PURE__ */ import_jsx_runtime.jsx(RefreshCw, {
								size: 14,
								className: "text-[#F4F4F5] animate-spin shrink-0",
								"aria-hidden": "true"
							}) : /* @__PURE__ */ import_jsx_runtime.jsx(Check, {
								size: 14,
								className: "text-[#F4F4F5] shrink-0",
								"aria-hidden": "true"
							}), /* @__PURE__ */ import_jsx_runtime.jsx("span", {
								className: "truncate",
								children: isChecking ? "Memeriksa rilis terbaru di GitHub..." : checkStatus === "error" ? "Versi v4.6.6 aktif (pemeriksaan jaringan ditunda)" : `Versi terbaru sudah terpasang · v4.6.6`
							})]
						}), !isChecking && /* @__PURE__ */ import_jsx_runtime.jsx("button", {
							type: "button",
							onClick: onRetryCheck,
							className: "text-[11px] font-medium text-[#A1A1AA] hover:text-[#F4F4F5] min-h-[36px] px-2 shrink-0 whitespace-nowrap",
							children: "Periksa Lagi"
						})]
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "divide-y divide-white/[0.06]",
						children: CHANGELOG.map((entry) => /* @__PURE__ */ import_jsx_runtime.jsxs("section", {
							className: "py-3.5 first:pt-1 space-y-2.5",
							children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
								className: "flex items-center justify-between gap-2 text-xs",
								children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", {
									className: "font-semibold text-[#F4F4F5]",
									children: entry.title
								}), /* @__PURE__ */ import_jsx_runtime.jsxs("span", {
									className: "font-mono tabular-nums text-[#71717A] shrink-0",
									children: ["v", entry.version]
								})]
							}), /* @__PURE__ */ import_jsx_runtime.jsx("ul", {
								className: "space-y-2 text-[13px] text-[#A1A1AA] leading-relaxed",
								children: entry.notes.map((note, idx) => /* @__PURE__ */ import_jsx_runtime.jsxs("li", {
									className: "flex items-start gap-2.5",
									children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", {
										className: "w-1.5 h-1.5 rounded-full bg-white/35 mt-2 shrink-0",
										"aria-hidden": "true"
									}), /* @__PURE__ */ import_jsx_runtime.jsx("span", { children: note })]
								}, idx))
							})]
						}, entry.version))
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx("button", {
						type: "button",
						onClick: onClose,
						className: "w-full min-h-[46px] rounded-xl bg-[#15151B] text-xs font-semibold text-[#F4F4F5] hover:bg-[#1C1C24] transition-colors active:scale-[0.97]",
						children: "Tutup"
					})
				] })
			})]
		})
	}) });
}
export { ReleaseUpdateSheet };
