/*
 * WMA301 recovery Web UI (single page) for the U-Boot failsafe httpd of
 * Yuzhii0718/uboot-airoha-mediatek (2026.10). APIs used:
 *   /version /sysinfo /sysinfo/nand /logs/poll /upload /result /last-error
 *   /reboot /reboot-failsafe /boot /backup/info /backup/main
 *   /wma301/health /wma301/fitinfo /wma301/fitcheck /wma301/reset-config
 *   /wma301/fw-policy
 */
"use strict";

const S = { ver: "", sys: null, nand: null, health: null, fit: null, allowOtherFw: false, route: "", busy: false };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g,
	(c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const human = (n) => n >= 1048576 ? (n / 1048576).toFixed(2) + " MiB" :
	n >= 1024 ? (n / 1024).toFixed(0) + " KiB" : n + " B";
const macText = () => String((S.sys && S.sys.mac) || "").toUpperCase();
const legacyVol = (h) => h && h.ubi && Array.isArray(h.ubi.volumes)
	? h.ubi.volumes.find((v) => v.id === 0 && v.name === "0") : null;

const ROUTES = [
	{ id: "firmware", title: "固件" },
	{ id: "initramfs", title: "内存启动" },
	{ id: "uboot", title: "U-Boot 更新" },
	{ id: "backup", title: "备份" },
	{ id: "system", title: "系统" },
];

/* ------------------------------------------------------------ http ---- */
async function get(url, asJson) {
	const r = await fetch(url, { cache: "no-store" });
	if (!r.ok) throw new Error(url + " HTTP " + r.status);
	return asJson ? r.json() : r.text();
}
async function post(url, fields, asJson) {
	const fd = new FormData();
	for (const k in fields) fd.append(k, fields[k]);
	const r = await fetch(url, { method: "POST", body: fd, cache: "no-store" });
	const text = await r.text();
	if (!r.ok) throw new Error(text || ("HTTP " + r.status));
	return asJson ? JSON.parse(text) : text;
}
async function exists(url) {
	try { return (await fetch(url, { cache: "no-store" })).ok; } catch (e) { return false; }
}
function uploadXhr(field, file, onProgress) {
	return new Promise((resolve, reject) => {
		const fd = new FormData();
		fd.append(field, file);
		const x = new XMLHttpRequest();
		x.upload.onprogress = (e) => { if (e.total) onProgress(e.loaded / e.total); };
		x.onload = () => x.status === 200 ? resolve(x.responseText) : reject(new Error("HTTP " + x.status));
		x.onerror = () => reject(new Error("网络错误，连接已断开"));
		x.open("POST", "/upload");
		x.send(fd);
	});
}
function parseFailure(text) {
	const out = { code: "", error: "" };
	for (const l of String(text).split("\n")) {
		if (l.indexOf("code:") === 0) out.code = l.slice(5);
		if (l.indexOf("error:") === 0) out.error = l.slice(6);
	}
	return out;
}
async function lastError() {
	try { return await get("/last-error", true); } catch (e) { return { code: 0, error: "" }; }
}

/* --------------------------------------------------------- sha-256 ----- */
/* crypto.subtle is unavailable on plain http://192.168.1.1, so hash in JS. */
const SHA_K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
	0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
	0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
function sha256(bytes) {
	const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
		0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
	const w = new Uint32Array(64);
	const n = bytes.length, total = ((n + 9 + 63) >> 6) << 6;
	const tail = new Uint8Array(total - (n & ~63));
	tail.set(bytes.subarray(n & ~63));
	tail[n & 63] = 0x80;
	const bits = n * 8, dv = new DataView(tail.buffer);
	dv.setUint32(tail.length - 8, Math.floor(bits / 0x100000000));
	dv.setUint32(tail.length - 4, bits >>> 0);
	const block = (src, off) => {
		for (let i = 0; i < 16; i++)
			w[i] = (src[off + i * 4] << 24) | (src[off + i * 4 + 1] << 16) | (src[off + i * 4 + 2] << 8) | src[off + i * 4 + 3];
		for (let i = 16; i < 64; i++) {
			const a = w[i - 15], b = w[i - 2];
			const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
			const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
			w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
		}
		let [A, B, C, D, E, F, G, H] = h;
		for (let i = 0; i < 64; i++) {
			const S1 = ((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7));
			const t1 = (H + S1 + ((E & F) ^ (~E & G)) + SHA_K[i] + w[i]) | 0;
			const S0 = ((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10));
			const t2 = (S0 + ((A & B) ^ (A & C) ^ (B & C))) | 0;
			H = G; G = F; F = E; E = (D + t1) | 0; D = C; C = B; B = A; A = (t1 + t2) | 0;
		}
		h[0] += A; h[1] += B; h[2] += C; h[3] += D; h[4] += E; h[5] += F; h[6] += G; h[7] += H;
	};
	for (let off = 0; off + 64 <= (n & ~63); off += 64) block(bytes, off);
	for (let off = 0; off < tail.length; off += 64) block(tail, off);
	return Array.from(h, (x) => x.toString(16).padStart(8, "0")).join("");
}

/* ------------------------------------------------------------ modal --- */
function modal(html) { $("modal_box").innerHTML = html; $("modal").classList.add("on"); }
function closeModal() { $("modal").classList.remove("on"); }
function confirmBox(title, body, okText, danger, word) {
	return new Promise((resolve) => {
		const done = (ok) => {
			document.removeEventListener("keydown", onKey);
			closeModal();
			resolve(ok);
		};
		const onKey = (ev) => {
			if (ev.key === "Escape") { ev.preventDefault(); done(false); }
			else if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); $("cf_ok").click(); }
		};
		modal(`<h3>${esc(title)}</h3><div>${body}</div>` +
			(word ? `<p>请输入 <b>${esc(word)}</b> 确认：</p><input type="text" id="cf_word">` : "") +
			`<div class="row" style="justify-content:flex-end">
			<button class="btn" id="cf_no">取消</button>
			<button class="btn ${danger ? "dng" : "pri"}" id="cf_ok">${esc(okText)}</button></div>`);
		document.addEventListener("keydown", onKey);
		$("cf_no").onclick = () => done(false);
		$("cf_ok").onclick = () => {
			if (word && $("cf_word").value.trim() !== word) { $("cf_word").focus(); return; }
			done(true);
		};
		($("cf_word") || $("cf_ok")).focus();
	});
}
function errorHtml(title, info) {
	return `<div class="note err"><b>${esc(title)}</b>` +
		(info && (info.error || info.code) ? `<div class="mono">${esc(info.error || "")}${info.code ? "（代码 " + esc(info.code) + "）" : ""}</div>` : "") +
		`</div>`;
}

/* ------------------------------------------------------------ shell --- */
async function boot() {
	try { S.ver = (await get("/version")).trim(); } catch (e) { S.ver = ""; }
	try { S.sys = await get("/sysinfo", true); } catch (e) { S.sys = null; }
	try { S.nand = await get("/sysinfo/nand", true); } catch (e) { S.nand = null; }
	try { const p = await get("/wma301/fw-policy", true); S.allowOtherFw = !!(p && p.allow_other_fw); } catch (e) { S.allowOtherFw = false; }
	const model = S.sys && S.sys.board && S.sys.board.model;
	$("top_model").textContent = model || "U-Boot Web Recovery";
	$("top_ver").textContent = (S.ver.match(/U-Boot \S+/) || ["U-Boot"])[0];
	$("top_ver").title = S.ver;
	renderFoot();
	window.addEventListener("hashchange", route);
	window.addEventListener("beforeunload", (ev) => {
		if (S.busy) { ev.preventDefault(); ev.returnValue = ""; }
	});
	$("modal").addEventListener("click", (ev) => {
		if (ev.target.id === "modal" && !S.busy && $("cf_no")) $("cf_no").click();
	});
	route();
}
function renderNav() {
	$("nav").innerHTML = ROUTES.map((r) =>
		`<a href="#${r.id}" class="${r.id === S.route ? "on" : ""}">${r.title}</a>`).join("");
}
function renderFoot() {
	$("foot").innerHTML =
		`<div class="mono">${esc(S.ver)}</div>
		<div>底层：<a href="https://github.com/Yuzhii0718/uboot-airoha-mediatek" target="_blank" rel="noopener">Yuzhii0718/uboot-airoha-mediatek</a>
		· 适配：<a href="https://github.com/pzcn/bl-mt798x-dhcpd/tree/feat/wma301-uboot-2026.10" target="_blank" rel="noopener">pzcn/bl-mt798x-dhcpd</a>
		· GPL-2.0</div>`;
}
function route() {
	if (S.busy) return;
	let id = (location.hash || "#firmware").slice(1);
	if (["flashing", "booting", "fail", "reboot"].indexOf(id) >= 0) id = id === "reboot" ? "system" : "firmware";
	const r = ROUTES.find((x) => x.id === id) || ROUTES[0];
	S.route = r.id;
	renderNav();
	VIEWS[r.id]();
}
function view(html) { $("view").innerHTML = html; }

/* --------------------------------------------------- upload pipeline -- */
function sniff(buf) {
	const b = new Uint8Array(buf);
	const s = (o, n) => String.fromCharCode.apply(null, b.slice(o, o + n));
	if (b[0] === 0xd0 && b[1] === 0x0d && b[2] === 0xfe && b[3] === 0xed) return "FIT 镜像";
	if (s(257, 5) === "ustar") return "sysupgrade 包（tar）";
	if (s(0, 7) === "WMABL33" && b[7] === 0) return "WMA301 BL33 更新包";
	if (b[0] === 0xfd && s(1, 4) === "7zXZ") return "xz 压缩数据";
	return "";
}
function checkWmabl33Header(hdr, fileSize) {
	if (hdr.length < 128) return "文件小于 128 字节";
	const dv = new DataView(hdr.buffer, hdr.byteOffset, hdr.byteLength);
	if (dv.getUint32(8, true) !== 1 || dv.getUint32(12, true) !== 128 || dv.getUint32(124, true) !== 0)
		return "不支持的 WMABL33 版本";
	let board = "";
	for (let i = 16; i < 48 && hdr[i]; i++) board += String.fromCharCode(hdr[i]);
	if (board !== "tplink,wma301-v2")
		return "适用机型不匹配：" + (board || "未知") + "（本机为 tplink,wma301-v2）";
	const xzLen = dv.getUint32(48, true);
	if (!xzLen || 128 + xzLen !== fileSize)
		return "文件长度与包头不符，可能损坏或不完整";
	return "";
}
function dropZone(id, accept, hint) {
	return `<label class="drop" id="${id}_drop"><input type="file" id="${id}_file" accept="${accept}">
		<b>点击选择文件，或拖入此处</b><span class="sub">${hint}</span></label>`;
}
function bindDrop(id, onFile) {
	const d = $(id + "_drop"), f = $(id + "_file");
	f.onchange = () => f.files[0] && onFile(f.files[0]);
	d.ondragover = (e) => { e.preventDefault(); d.classList.add("over"); };
	d.ondragleave = () => d.classList.remove("over");
	d.ondrop = (e) => { e.preventDefault(); d.classList.remove("over"); if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]); };
}

const KIND = {
	firmware: { title: "固件", go: "开始刷入",
		msg: () => "将写入 <b>fit</b> 卷并重置 <b>rootfs_data</b>，其余分区不变。" +
			(legacyVol(S.health) ? "同时回收原厂遗留卷 <b>0</b>。" : "") },
	initramfs: { title: "内存启动镜像", go: "启动", msg: () => "仅在内存运行，不写入 Flash。" },
	fip: { title: "U-Boot 更新包", go: "开始更新", msg: () => "将更新 BL33，保留原厂 BL2/BL31。" },
};

async function precheck(file, kind, area) {
	if (!KIND[kind]) { area.innerHTML = errorHtml("不支持该操作", null); return; }
	const type = sniff(await file.slice(0, 512).arrayBuffer());
	const bad = (title, hint) => {
		area.innerHTML = errorHtml(title, { error: hint }) +
			`<div class="row"><button class="btn" onclick="route()">重新选择</button></div>`;
	};
	if (kind === "fip") {
		if (type !== "WMA301 BL33 更新包")
			return bad("这不是 WMABL33 更新包", "请选择 WMA301_BL33_UPDATE.bin");
		const err = checkWmabl33Header(new Uint8Array(await file.slice(0, 128).arrayBuffer()), file.size);
		if (err) return bad("BL33 更新包无效", err);
	}
	if (kind === "firmware") {
		if (type === "WMA301 BL33 更新包")
			return bad("这是 U-Boot 更新包", "请切换到「U-Boot 更新」页面上传 WMA301_BL33_UPDATE.bin");
		if (!S.allowOtherFw && type !== "FIT 镜像")
			return bad("不支持该固件格式", (type ? "这是 " + type + "。" : "") +
				"默认仅支持 FIT 镜像；如需刷入集客等其他类型固件，请先在「系统 → 刷写设置」中开启。");
	}
	runUpload(kind, file, area);
}

async function runUpload(kind, file, area) {
	const k = KIND[kind];
	S.busy = true;
	try {
		area.innerHTML = `<div><b>${esc(file.name)}</b> · ${human(file.size)}</div>
			<div class="bar"><i id="up_bar"></i></div><div class="sub" id="up_txt">正在上传…</div>`;
		const resp = await uploadXhr(kind, file, (p) => {
			$("up_bar").style.width = (p * 100).toFixed(0) + "%";
			$("up_txt").textContent = "正在上传 " + (p * 100).toFixed(0) + "%";
		});
		if (resp.split("\n")[0].trim() === "fail") {
			S.busy = false;
			area.innerHTML = errorHtml("校验未通过，未写入任何内容", parseFailure(resp)) +
				`<div class="row"><button class="btn" onclick="route()">重新选择</button></div>`;
			return;
		}
		const parts = resp.trim().split(" ");
		area.innerHTML = `<div class="note ok">校验通过。</div>
			<div class="kv"><div>文件</div><div>${esc(file.name)}</div><div>大小</div><div>${human(+parts[0] || file.size)}</div>
			<div>MD5</div><div class="mono">${esc(parts[1] || "")}</div></div>
			<div class="note">${k.msg()}</div>
			<div class="row"><button class="btn" id="up_cancel">取消</button>
			<button class="btn big pri" id="up_go">${k.go}</button></div>`;
		const go = await new Promise((res) => { $("up_go").onclick = () => res(true); $("up_cancel").onclick = () => res(false); });
		if (!go) { S.busy = false; route(); return; }
		area.innerHTML = `<h3>${kind === "initramfs" ? "正在启动…" : "正在写入" + k.title + "…"}</h3>
			<div class="bar indet"><i></i></div>` +
			(kind === "initramfs" ? "" : `<div class="note warn"><b>写入期间请勿断电</b>或关闭页面。</div>`);
		const result = await get("/result");
		if (result.split("\n")[0].trim() !== "success") {
			const info = parseFailure(result);
			const le = (!info.error && !info.code) ? await lastError() : info;
			S.busy = false;
			area.innerHTML = errorHtml("写入失败", le) +
				`<div class="row"><button class="btn" onclick="route()">返回</button></div>`;
			return;
		}
		S.busy = false;
		if (kind === "initramfs") {
			area.innerHTML = `<div class="note ok"><b>已从内存启动。</b>约 1 分钟后可访问
				<a href="http://192.168.1.1/">http://192.168.1.1/</a>，断电后恢复原状。</div>`;
			return;
		}
		area.innerHTML = `<div class="note ok"><b>${k.title}写入成功，读回校验通过。</b></div>
			<div class="row">${kind === "firmware"
				? `<button class="btn big pri" onclick="doBoot('boot')">启动系统</button>`
				: `<button class="btn big pri" onclick="doBoot('failsafe')">重启并回到恢复模式</button>`}
			<button class="btn" onclick="doBoot('reboot')">重启</button></div>`;
	} catch (e) {
		S.busy = false;
		area.innerHTML = errorHtml("操作中断：" + e.message, null) +
			`<div class="row"><button class="btn" onclick="route()">返回</button></div>`;
	}
}

async function doBoot(mode) {
	const urls = { reboot: "/reboot", failsafe: "/reboot-failsafe", boot: "/boot" };
	const texts = { reboot: "正在重启…", failsafe: "正在重启并回到恢复模式…", boot: "正在启动系统…" };
	try { await get(urls[mode]); } catch (e) { /* device may already be going down */ }
	view(`<div class="card"><h2>${texts[mode]}</h2><div class="bar indet"><i></i></div>
		<p class="sub" id="wait_txt">${mode === "failsafe" ? "恢复模式就绪后将自动刷新。" :
		"系统启动后请访问系统管理地址。"}</p></div>`);
	if (mode === "failsafe") {
		const t0 = Date.now();
		const poll = async () => {
			if (await exists("/version")) { location.href = "/"; return; }
			if (Date.now() - t0 < 120000) setTimeout(poll, 2000);
			else $("wait_txt").textContent = "等待超时，请手动刷新页面。";
		};
		setTimeout(poll, 4000);
	}
}

/* ------------------------------------------------------------ views --- */
const VIEWS = {};

function fmtTime(ts) {
	if (!ts) return "—";
	const d = new Date(ts * 1000);
	return isNaN(d) ? "—" : d.toLocaleString();
}
function fitSummary(f) {
	if (!f) return "正在读取…";
	if (!f.present) return '<span class="chip warn">未安装</span>';
	if (f.error) return `<span class="chip err">${esc(f.error)}</span>`;
	const kernel = (f.images || []).find((i) => i.type === "kernel");
	return `${esc((kernel && kernel.description) || f.config || f.description || "FIT")}
		<div class="hint">${esc(f.config || "")}${f.config ? " · " : ""}编译于 ${esc(fmtTime(f.timestamp))} · ${human(f.volume_bytes || 0)}</div>`;
}
function nandChipText(n) {
	const nd = n && n.nand;
	if (!nd || !nd.present) return "";
	const master = (nd.parts || []).find((p) => p.master);
	const sz = master && master.size ? (master.size / 1048576).toFixed(0) + " MiB" : "";
	return [nd.model, sz].filter(Boolean).join(" · ");
}
function healthSummary(h) {
	const chip = nandChipText(S.nand);
	const chipHtml = chip ? `<div class="hint mono">${esc(chip)}</div>` : "";
	if (!h) return "正在读取…" + chipHtml;
	if (!h.ubi) return `<span class="chip err">UBI 未挂载</span>` + chipHtml;
	const u = h.ubi;
	const spare = u.spare_pebs > 2 ? "ok" : u.spare_pebs > 0 ? "warn" : "err";
	return `<span class="chip ${spare}">备用块 ${u.spare_pebs}</span> 坏块 ${h.chip_bad_blocks >= 0 ? h.chip_bad_blocks : "?"}` +
		chipHtml +
		`<div class="hint">最大擦写 ${u.max_ec} · 平均 ${u.mean_ec}${u.corr_pebs ? " · 待修复 " + u.corr_pebs : ""}</div>`;
}
function rootfsSummary(h) {
	if (!h) return "正在读取…";
	if (!h.ubi) return `<span class="chip err">UBI 未挂载</span>`;
	const rf = (h.ubi.volumes || []).find((v) => v.name === "rootfs_data");
	const leg = legacyVol(h);
	return `${rf ? human(rf.size) : '<span class="chip warn">未创建</span>'}` +
		(leg ? `<div class="hint">可回收 ${human(leg.size)}</div>` : "");
}
function legacyNoticeHtml(h) {
	const leg = legacyVol(h);
	return leg ? `<div class="note">检测到原厂遗留卷 <b>0</b>（${human(leg.size)}），刷入固件或<a href="#system">清除系统配置</a>时会自动回收。</div>` : "";
}
function ubiVolumesHtml(h) {
	if (!h) return "正在读取…";
	if (!h.ubi) return '<span class="chip err">UBI 未挂载</span>';
	const vols = h.ubi.volumes || [];
	if (!vols.length) return '<span class="sub">无卷信息</span>';
	return `<table><thead><tr><th>ID</th><th>卷名</th><th class="r">大小</th></tr></thead><tbody>` +
		vols.map((v) => `<tr><td class="mono">${v.id}</td><td class="mono">${esc(v.name)} ` +
			(v.id === 0 && v.name === "0" ? '<span class="chip warn">遗留，刷机或重置时回收</span>' : "") +
			`</td><td class="r">${human(v.size)}</td></tr>`).join("") + `</tbody></table>`;
}

function otherFwBannerHtml() {
	return S.allowOtherFw
		? `<div class="note warn">已开启「允许刷入其他类型固件」（跳过机型与格式校验，仅本次有效）。<button class="btn sm" id="b_close_other" style="margin-left:8px">关闭</button></div>`
		: "";
}
async function setAllowOtherFw(on) {
	const r = await post("/wma301/fw-policy", { allow: on ? "1" : "0" }, true);
	S.allowOtherFw = !!(r && r.allow_other_fw);
	return S.allowOtherFw;
}

VIEWS.firmware = () => {
	view(`<div class="grid">
		<div class="stat"><div class="k">U-Boot</div><div class="v">${esc((S.ver.match(/U-Boot \S+/) || ["2026.10"])[0])}</div></div>
		<div class="stat"><div class="k">MAC</div><div class="v mono">${esc(macText() || "—")}<div class="hint mono">192.168.1.1</div></div></div>
		<div class="stat"><div class="k">可写空间</div><div class="v" id="st_rootfs">${rootfsSummary(S.health)}</div></div>
		<div class="stat"><div class="k">NAND</div><div class="v" id="st_health">${healthSummary(S.health)}</div></div>
		</div>
		<div class="card" style="margin-top:16px"><h2>已安装固件</h2>
		<div id="st_fit">${fitSummary(S.fit)}</div>
		<div class="row"><button class="btn" id="b_check">完整性检查</button><span class="sub" id="chk_txt" style="margin:0"></span></div></div>
		<div class="card"><h2>刷入固件</h2>
		<p class="sub">刷写 <span class="mono">.itb</span> / <span class="mono">.bin</span> 固件（会清空系统配置）。</p>
		<div id="st_leg">${legacyNoticeHtml(S.health)}</div>
		<div id="st_other">${otherFwBannerHtml()}</div>
		<div id="fw_area">${dropZone("fw", ".itb,.bin", "支持 .itb / .bin 固件")}</div></div>`);
	bindDrop("fw", (f) => precheck(f, "firmware", $("fw_area")));
	$("b_check").onclick = fitCheck;
	if ($("b_close_other")) $("b_close_other").onclick = async () => {
		try { await setAllowOtherFw(false); if ($("st_other")) $("st_other").innerHTML = ""; } catch (e) { /* ignore */ }
	};
	refreshStatus();
};

async function refreshStatus() {
	try { S.health = await get("/wma301/health", true); } catch (e) { S.health = null; }
	try { S.fit = await get("/wma301/fitinfo", true); } catch (e) { S.fit = { present: true, error: "读取失败" }; }
	if (S.route === "firmware") {
		if ($("st_rootfs")) $("st_rootfs").innerHTML = rootfsSummary(S.health);
		if ($("st_health")) $("st_health").innerHTML = healthSummary(S.health);
		if ($("st_fit")) $("st_fit").innerHTML = fitSummary(S.fit);
		if ($("st_leg")) $("st_leg").innerHTML = legacyNoticeHtml(S.health);
	} else if (S.route === "system" && $("sys_ubi")) {
		$("sys_ubi").innerHTML = ubiVolumesHtml(S.health);
	}
}

async function fitCheck() {
	const btn = $("b_check"), txt = $("chk_txt");
	btn.disabled = true; S.busy = true;
	txt.textContent = "正在校验…";
	try {
		const r = await post("/wma301/fitcheck", {}, true);
		const stage = { read: "NAND 读取出错", format: "不是有效的 FIT", hash: "哈希不匹配", size: "卷过大" };
		txt.innerHTML = !r.present ? '<span class="chip warn">没有已安装的固件</span>' :
			r.ok ? `<span class="chip ok">完整</span> 已校验 ${human(r.bytes)}` :
			`<span class="chip err">${esc(stage[r.stage] || "失败")}</span> ${esc(r.error || "")}，建议重刷固件`;
	} catch (e) {
		txt.textContent = "检查失败：" + e.message;
	}
	btn.disabled = false; S.busy = false;
}

VIEWS.initramfs = () => {
	view(`<div class="card"><h2>内存启动</h2>
		<p class="sub">从内存临时运行镜像，不写入 Flash。</p>
		<div id="ir_area">${dropZone("ir", ".itb,.bin", "通常是 *-initramfs-recovery.itb")}</div></div>`);
	bindDrop("ir", (f) => precheck(f, "initramfs", $("ir_area")));
};

VIEWS.uboot = () => {
	view(`<div class="card"><h2>U-Boot 更新</h2>
		<p class="sub">上传 <span class="mono">WMA301_BL33_UPDATE.bin</span> 更新 BL33（保留原厂 BL2/BL31，仅限已改造设备）。</p>
		<div id="ub_area">${dropZone("ub", ".bin", "仅支持 WMA301_BL33_UPDATE.bin")}</div></div>`);
	bindDrop("ub", (file) => precheck(file, "fip", $("ub_area")));
};

VIEWS.backup = async () => {
	const sums = {};
	view(`<div class="card"><h2>备份</h2>
		<p class="sub">只读备份底层分区；art 与 factory_info 含校准及 MAC 数据，请妥善保存。</p>
		<div class="row" style="margin-top:0"><button class="btn big pri" id="bk_all" disabled>备份全部分区</button>
		<button class="btn" id="bk_sums" disabled>下载 SHA256SUMS.txt</button>
		<span class="sub" id="bk_all_s" style="margin:0"></span></div>
		<div id="bk_list" style="margin-top:14px">正在读取分区表…</div></div>`);
	try {
		const info = await get("/backup/info", true);
		const parts = (info.mtd && info.mtd.parts) || [];
		const mac = (macText() || "wma301").replace(/:/g, "");
		$("bk_list").innerHTML = `<table><thead><tr><th>分区</th><th class="r">大小</th><th></th></tr></thead><tbody>` +
			parts.map((p, i) => `<tr><td>${esc(p.name)}
				${p.name === "art" || p.name === "factory_info" ? '<span class="chip warn">重要</span>' : ""}
				<div class="hint mono" id="bk_h${i}"></div></td>
				<td class="r">${human(p.size)}</td><td class="r"><button class="btn sm" data-i="${i}">下载</button>
				<span class="sub" id="bk_s${i}"></span></td></tr>`).join("") + `</tbody></table>`;
		const one = (i) => downloadPart(parts[i], mac, i, sums);
		$("bk_list").querySelectorAll("button[data-i]").forEach((b) => { b.onclick = () => one(+b.dataset.i); });
		$("bk_all").disabled = !parts.length;
		$("bk_sums").onclick = () => {
			const lines = parts.filter((p) => sums[p.name]).map((p) => `${sums[p.name].digest}  ${sums[p.name].file}\n`);
			if (!lines.length) return;
			const a = document.createElement("a");
			a.href = URL.createObjectURL(new Blob(lines, { type: "text/plain" }));
			a.download = `${mac}_SHA256SUMS.txt`;
			document.body.appendChild(a); a.click(); a.remove();
			setTimeout(() => URL.revokeObjectURL(a.href), 10000);
		};
		$("bk_all").onclick = async () => {
			S.busy = true;
			$("bk_all").disabled = true;
			let ok = 0;
			try {
				for (let i = 0; i < parts.length; i++) {
					$("bk_all_s").textContent = `正在备份 ${parts[i].name}（${i + 1}/${parts.length}）`;
					if (await one(i)) ok++;
				}
				$("bk_all_s").textContent = ok === parts.length ? `✓ 已保存 ${ok} 个文件` : `完成 ${ok}/${parts.length}，失败项请单独重试`;
			} finally {
				S.busy = false;
				$("bk_all").disabled = false;
			}
		};
	} catch (e) {
		$("bk_list").innerHTML = errorHtml("读取分区表失败：" + e.message, null);
	}
};

async function downloadPart(p, mac, i, sums) {
	const btn = document.querySelector(`button[data-i="${i}"]`), status = $("bk_s" + i);
	const wasBusy = S.busy;
	S.busy = true;
	if (btn) btn.disabled = true;
	try {
		const fd = new FormData();
		fd.append("mode", "part"); fd.append("storage", "mtd"); fd.append("target", p.name);
		const r = await fetch("/backup/main", { method: "POST", body: fd });
		if (!r.ok) throw new Error("HTTP " + r.status);
		const reader = r.body.getReader();
		const data = new Uint8Array(p.size); let got = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			if (got + value.length > p.size) throw new Error("数据超长");
			data.set(value, got); got += value.length;
			status.textContent = (got / p.size * 100).toFixed(0) + "%";
		}
		if (got !== p.size) throw new Error("长度不对：" + got + " / " + p.size);
		status.textContent = "计算 SHA-256…";
		await new Promise((r2) => setTimeout(r2, 0));
		const digest = sha256(data), filename = `${mac}_${p.name}.bin`;
		const a = document.createElement("a");
		a.href = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
		a.download = filename;
		document.body.appendChild(a); a.click(); a.remove();
		setTimeout(() => URL.revokeObjectURL(a.href), 10000);
		$("bk_h" + i).textContent = "SHA-256 " + digest;
		status.textContent = "✓ 已保存";
		if (sums) {
			sums[p.name] = { file: filename, digest };
			if ($("bk_sums")) $("bk_sums").disabled = false;
		}
		return true;
	} catch (e) {
		status.textContent = "失败：" + e.message;
		return false;
	} finally {
		S.busy = wasBusy;
		if (btn) btn.disabled = false;
	}
}

async function fetchAllLogs() {
	let all = [], before = 0;
	for (let step = 0; step < 4; step++) {
		const fields = before ? { limit: "24", before: String(before) } : { limit: "24" };
		const r = await post("/logs/poll", fields, true);
		const list = (r && r.entries) || [];
		if (!list.length) break;
		all = list.concat(all);
		if (!r.has_older || list[0].seq <= 1) break;
		before = list[0].seq;
	}
	return all;
}
async function exportDiag() {
	const btn = $("b_diag"), txt = $("diag_txt");
	btn.disabled = true;
	txt.textContent = "正在收集…";
	try {
		const mac = (macText() || "wma301").replace(/:/g, "");
		let logs = [], logErr = "";
		try { logs = await fetchAllLogs(); } catch (e) { logErr = e.message; }
		try { S.health = await get("/wma301/health", true); } catch (e) { /* keep cached */ }
		try { S.fit = await get("/wma301/fitinfo", true); } catch (e) { /* keep cached */ }
		const lines = [
			"WMA301 U-Boot 2026.10 Diagnostics",
			"Version: " + (S.ver || "n/a"),
			"MAC: " + (macText() || "n/a"),
			"NAND: " + (nandChipText(S.nand) || "n/a"),
			"AllowOtherFw: " + S.allowOtherFw,
			"",
			"=== /sysinfo ===",
			JSON.stringify(S.sys, null, 2),
			"",
			"=== /sysinfo/nand ===",
			JSON.stringify(S.nand, null, 2),
			"",
			"=== /wma301/health ===",
			JSON.stringify(S.health, null, 2),
			"",
			"=== /wma301/fitinfo ===",
			JSON.stringify(S.fit, null, 2),
			"",
			"=== /logs/poll ===",
		];
		if (logErr) lines.push("Error: " + logErr);
		else if (!logs.length) lines.push("(empty)");
		else for (const e of logs)
			lines.push(`[${e.uptime_ms}ms] [${e.level}] ${e.component}/${e.event}: ${e.message}`);
		const a = document.createElement("a");
		a.href = URL.createObjectURL(new Blob([lines.join("\n") + "\n"], { type: "text/plain" }));
		a.download = `${mac}_diag.txt`;
		document.body.appendChild(a); a.click(); a.remove();
		setTimeout(() => URL.revokeObjectURL(a.href), 10000);
		txt.innerHTML = `<span class="chip ok">已导出</span> ${logs.length} 条日志`;
	} catch (e) {
		txt.textContent = "导出失败：" + e.message;
	}
	btn.disabled = false;
}

VIEWS.system = () => {
	view(`<div class="card"><h2>系统操作</h2>
		<div class="row" style="margin-top:0">
		<button class="btn big pri" id="b_boot">启动系统</button>
		<button class="btn big" id="b_reboot">重启设备</button>
		<button class="btn big" id="b_failsafe">重启并进入恢复模式</button></div>
		<div class="row"><button class="btn" id="b_diag">导出诊断日志</button><span class="sub" id="diag_txt" style="margin:0"></span></div>
		<p class="sub" style="margin-top:12px">进恢复模式：上电按住 Reset/Mesh 至绿灯闪烁，或在系统中执行 <span class="mono">reboot-recovery</span>。</p></div>
		<div class="card"><h2>刷写设置</h2>
		<label class="toggle"><input type="checkbox" id="opt_other_fw"${S.allowOtherFw ? " checked" : ""}>
		<span><b>允许刷入其他类型固件</b><span class="hint">跳过机型与格式校验（如集客等第三方 .bin/.itb 固件），仅本次恢复有效，重启后自动关闭。</span></span></label>
		<div class="sub" id="opt_other_txt" style="margin:8px 0 0">${S.allowOtherFw ? '<span class="chip warn">已开启（仅本次有效）</span>' : ""}</div></div>
		<div class="card"><h2>UBI 卷</h2>
		<div id="sys_ubi">${ubiVolumesHtml(S.health)}</div></div>
		<div class="card"><h2>清除系统配置</h2>
		<p class="sub">重建 <span class="mono">rootfs_data</span> 恢复出厂设置，不影响固件与底层分区。</p>
		<div class="row" style="margin-top:0"><button class="btn dng" id="b_reset">清除系统配置</button><span class="sub" id="reset_txt" style="margin:0"></span></div></div>`);
	$("b_boot").onclick = () => doBoot("boot");
	$("b_reboot").onclick = () => doBoot("reboot");
	$("b_failsafe").onclick = () => doBoot("failsafe");
	$("b_diag").onclick = exportDiag;
	$("opt_other_fw").onchange = async (ev) => {
		const cb = ev.target, want = cb.checked, txt = $("opt_other_txt");
		cb.disabled = true;
		try {
			const on = await setAllowOtherFw(want);
			cb.checked = on;
			txt.innerHTML = on ? '<span class="chip warn">已开启（仅本次有效）</span>'
				: '<span class="chip ok">已关闭（默认严格校验）</span>';
		} catch (e) {
			cb.checked = !want;
			txt.textContent = "设置失败：" + e.message;
		}
		cb.disabled = false;
	};
	$("b_reset").onclick = async () => {
		if (!(await confirmBox("清除系统配置",
			"将清空 ImmortalWrt 所有设置并恢复出厂状态。",
			"清除", true, "RESET"))) return;
		$("b_reset").disabled = true;
		$("reset_txt").textContent = "正在清除…";
		try {
			await post("/wma301/reset-config", { confirm: "RESET" });
			$("reset_txt").innerHTML = '<span class="chip ok">已清除</span>';
			S.health = null;
			refreshStatus();
		} catch (e) {
			$("reset_txt").textContent = "失败：" + e.message;
		}
		$("b_reset").disabled = false;
	};
	if (!S.health) refreshStatus();
};

boot();
