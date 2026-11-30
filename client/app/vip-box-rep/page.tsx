"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import jsQR from "jsqr";
import { getApiUrl } from "@/config";

interface Occupant { passRef: string; name: string; isLead: boolean; }
interface Box { number: number; capacity: number; fixed: boolean; leadName: string | null; leadPresent: boolean; occupants: Occupant[]; count: number; }
interface Totals { openCount: number; openCapacity: number; boxesOpen: number; boxesFull: number; seatsLeft: number; }
interface Board { matchLabel: string; boxes: Box[]; totals: Totals; who?: string; }

const TOKEN_KEY = "vipbox_rep_token";

export default function VipRepBoardPage() {
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [data, setData] = useState<Board | null>(null);
  const [who, setWho] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busyBox, setBusyBox] = useState<number | null>(null);
  const [addName, setAddName] = useState<Record<number, string>>({});

  const [scanning, setScanning] = useState(false);
  const [manual, setManual] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanBusy = useRef(false);

  useEffect(() => { setToken(localStorage.getItem(TOKEN_KEY)); }, []);
  const signOut = useCallback(() => { localStorage.removeItem(TOKEN_KEY); setToken(null); setData(null); }, []);

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    const v = videoRef.current;
    if (v?.srcObject) (v.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
    setScanning(false);
  }, []);

  const loadBoard = useCallback(async (tkn: string) => {
    setErr(null);
    try {
      const res = await fetch(getApiUrl("vip-box/rep/board"), { headers: { Authorization: `Bearer ${tkn}` } });
      if (res.status === 401) { localStorage.removeItem(TOKEN_KEY); setToken(null); setData(null); return; }
      const json = await res.json();
      if (json?.success) { setData(json.data); if (json.data?.who) setWho(json.data.who); }
      else setErr(json?.message || "Could not load the board.");
    } catch { setErr("Could not load the board."); }
  }, []);

  useEffect(() => { if (token) loadBoard(token); }, [token, loadBoard]);

  async function login() {
    setLoginErr(null); setLoggingIn(true);
    try {
      const res = await fetch(getApiUrl("vip-box/rep/login"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: username.trim(), password }) });
      const json = await res.json();
      if (res.ok && json?.success && json.data?.token) {
        localStorage.setItem(TOKEN_KEY, json.data.token);
        setToken(json.data.token); setData(json.data); setWho(json.data.who || ""); setPassword("");
      } else setLoginErr(json?.message || "Login failed.");
    } catch { setLoginErr("Login failed."); }
    finally { setLoggingIn(false); }
  }

  const openByCode = useCallback(async (code: string) => {
    if (scanBusy.current) return; scanBusy.current = true; setLoginErr(null);
    try {
      const res = await fetch(getApiUrl("vip-box/rep/scan"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: code }) });
      const json = await res.json();
      if (res.ok && json?.success && json.data?.token) {
        localStorage.setItem(TOKEN_KEY, json.data.token); stopCamera();
        setToken(json.data.token); setData(json.data); setWho(json.data.who || "Scanned in");
      } else setLoginErr(json?.message || "Invalid QR code.");
    } catch { setLoginErr("Could not open board."); }
    finally { setTimeout(() => (scanBusy.current = false), 800); }
  }, [stopCamera]);

  const tick = useCallback(() => {
    const video = videoRef.current, canvas = canvasRef.current;
    if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(img.data, img.width, img.height);
        if (code?.data) { void openByCode(code.data.trim()); return; }
      }
    }
    rafRef.current = requestAnimationFrame(tick);
  }, [openByCode]);

  async function startCamera() {
    setLoginErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); setScanning(true); rafRef.current = requestAnimationFrame(tick); }
    } catch { setLoginErr("Could not access camera. Enter the code manually."); }
  }
  useEffect(() => () => stopCamera(), [stopCamera]);

  async function act(path: string, body: Record<string, unknown>, box: number) {
    if (!token) return;
    setErr(null); setBusyBox(box);
    try {
      const res = await fetch(getApiUrl(`vip-box/rep/${path}`), { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
      if (res.status === 401) { signOut(); return; }
      const json = await res.json();
      if (res.ok && json?.success) setData(json.data);
      else setErr(json?.message || "Action failed.");
    } catch { setErr("Action failed."); }
    finally { setBusyBox(null); }
  }

  // ---------- Entry ----------
  if (!token) {
    return (
      <div className="min-h-screen bg-neutral-950 text-white flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-sm">
          <h1 className="text-xl font-bold">VIP Box — Rep Access</h1>
          <p className="text-white/50 text-sm mt-1">Scan the VIP QR, or sign in with your username and password.</p>
          <div className="mt-5 rounded-2xl border border-white/15 bg-black/30 overflow-hidden">
            <video ref={videoRef} className={`w-full aspect-square object-cover bg-black ${scanning ? "" : "hidden"}`} muted playsInline />
            <canvas ref={canvasRef} className="hidden" />
            <div className="p-3">
              {!scanning
                ? <button onClick={startCamera} className="w-full rounded-xl bg-amber-500 text-black py-3 font-semibold">Scan VIP QR</button>
                : <button onClick={stopCamera} className="w-full rounded-xl border border-white/20 py-3 font-semibold">Stop camera</button>}
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <input value={manual} onChange={(e) => setManual(e.target.value.toUpperCase())} placeholder="NUSCVIP-… (code)" className="flex-1 rounded-lg bg-black/40 border border-white/20 px-3 py-2 text-sm" />
            <button onClick={() => manual.trim() && openByCode(manual.trim())} className="px-4 rounded-lg bg-white/10 border border-white/20 text-sm font-semibold">Open</button>
          </div>
          <div className="my-5 flex items-center gap-3 text-white/30 text-xs"><div className="h-px flex-1 bg-white/15" />OR SIGN IN<div className="h-px flex-1 bg-white/15" /></div>
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" autoCapitalize="none" autoCorrect="off" className="w-full rounded-lg bg-black/40 border border-white/20 px-3 py-2" />
          <input value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && username.trim() && password && login()} placeholder="Password" type="password" className="w-full mt-3 rounded-lg bg-black/40 border border-white/20 px-3 py-2" />
          {loginErr && <p className="text-red-400 text-sm mt-2">{loginErr}</p>}
          <button onClick={login} disabled={loggingIn || !username.trim() || !password} className="w-full mt-4 rounded-xl bg-amber-500 text-black py-2.5 font-semibold disabled:opacity-50">{loggingIn ? "Signing in…" : "Sign in"}</button>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-neutral-950 text-white flex items-center justify-center px-6">
        <div className="text-center">
          <p className="text-white/60">Loading the board…</p>
          {err && <p className="mt-3 text-red-400">{err}</p>}
          <button onClick={signOut} className="mt-4 text-xs text-white/50 underline">Sign out</button>
        </div>
      </div>
    );
  }

  const t = data.totals;
  const pct = t.openCapacity > 0 ? Math.round((t.openCount / t.openCapacity) * 100) : 0;

  return (
    <div className="min-h-screen bg-neutral-950 text-white px-4 py-5">
      <div className="max-w-md mx-auto">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-lg font-bold leading-tight">{data.matchLabel}</h1>
            <p className="text-[11px] text-white/50">VIP Boxes{who ? ` · ${who}` : ""}</p>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={() => token && loadBoard(token)} className="text-xs text-white/50 underline">Refresh</button>
            <button onClick={signOut} className="text-xs text-white/50 underline">Sign out</button>
          </div>
        </div>
        {err && <p className="mt-3 text-red-400 text-sm">{err}</p>}

        <div className="grid grid-cols-3 gap-2 mt-4">
          <div className="rounded-xl border border-white/15 bg-white/5 p-3 text-center">
            <div className="text-2xl font-bold">{t.openCount}<span className="text-sm text-white/40">/{t.openCapacity}</span></div>
            <div className="text-[10px] uppercase tracking-wide text-white/40 mt-0.5">People in</div>
          </div>
          <div className="rounded-xl border border-white/15 bg-white/5 p-3 text-center">
            <div className="text-2xl font-bold text-emerald-400">{t.seatsLeft}</div>
            <div className="text-[10px] uppercase tracking-wide text-white/40 mt-0.5">Seats left</div>
          </div>
          <div className="rounded-xl border border-white/15 bg-white/5 p-3 text-center">
            <div className="text-2xl font-bold text-amber-400">{t.boxesFull}<span className="text-sm text-white/40">/{t.boxesOpen}</span></div>
            <div className="text-[10px] uppercase tracking-wide text-white/40 mt-0.5">Boxes full</div>
          </div>
        </div>
        <div className="mt-2 h-1.5 w-full rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-amber-500" style={{ width: `${pct}%` }} /></div>

        <div className="mt-4 space-y-2.5">
          {data.boxes.map((b) => {
            const full = !b.fixed && b.count >= b.capacity;
            const nm = addName[b.number] || "";
            return (
              <div key={b.number} className={`rounded-2xl border p-3 ${b.fixed ? "border-white/10 bg-white/[0.03]" : full ? "border-red-500/40 bg-red-500/5" : "border-white/15 bg-white/5"}`}>
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold">Box {b.number}
                      {b.fixed && <span className="ml-2 text-[10px] uppercase tracking-wide text-white/40">reserved</span>}
                      {full && <span className="ml-2 text-[10px] uppercase tracking-wide text-red-400">full</span>}
                    </div>
                    <div className="text-[11px] text-white/50">{b.fixed ? "Permanently booked" : (b.leadName ? `VIP: ${b.leadName}` : "No VIP assigned")}</div>
                  </div>
                  <div className="text-xl font-bold tabular-nums">{b.fixed ? "—" : <>{b.count}<span className="text-sm text-white/40">/{b.capacity}</span></>}</div>
                </div>

                {!b.fixed && (
                  <>
                    {b.leadName && !b.leadPresent && (
                      <button onClick={() => act("seat-lead", { box: b.number }, b.number)} disabled={busyBox === b.number || full} className="mt-2 w-full rounded-lg border border-amber-500/40 text-amber-300 py-2 text-sm font-semibold disabled:opacity-40">Check in VIP: {b.leadName}</button>
                    )}

                    {b.occupants.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {b.occupants.map((o) => (
                          <div key={o.passRef} className="flex items-center gap-2 rounded-lg bg-black/30 border border-white/10 px-3 py-2">
                            <div className="flex-1 text-sm">{o.name}{o.isLead && <span className="ml-2 text-[10px] uppercase tracking-wide text-amber-400">VIP</span>}</div>
                            <select value="" onChange={(e) => { const tb = Number(e.target.value); if (tb) act("move-guest", { passRef: o.passRef, toBox: tb }, b.number); }} disabled={busyBox === b.number} className="rounded-lg bg-black/40 border border-white/20 px-2 py-1 text-xs text-white/80 disabled:opacity-40">
                              <option value="">Move…</option>
                              {data.boxes.filter((x) => !x.fixed && x.number !== b.number && x.count < x.capacity).map((x) => <option key={x.number} value={x.number}>→ Box {x.number} ({x.count}/{x.capacity})</option>)}
                            </select>
                            <button onClick={() => act("remove-guest", { passRef: o.passRef }, b.number)} disabled={busyBox === b.number} className="w-7 h-7 rounded-lg border border-white/20 text-white/50 disabled:opacity-40" title="Remove">×</button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="mt-2 flex gap-2">
                      <input value={nm} onChange={(e) => setAddName((p) => ({ ...p, [b.number]: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter" && nm.trim() && !full) { act("add-guest", { box: b.number, name: nm.trim() }, b.number); setAddName((p) => ({ ...p, [b.number]: "" })); } }} placeholder={full ? "Box is full" : "Add guest name"} disabled={full} className="flex-1 rounded-lg bg-black/40 border border-white/20 px-3 py-2 text-sm disabled:opacity-50" />
                      <button onClick={() => { if (nm.trim()) { act("add-guest", { box: b.number, name: nm.trim() }, b.number); setAddName((p) => ({ ...p, [b.number]: "" })); } }} disabled={busyBox === b.number || full || !nm.trim()} className="px-4 rounded-lg bg-amber-500 text-black font-semibold disabled:opacity-40">Add</button>
                    </div>
                    <div className="mt-1.5 text-[11px] text-white/40 text-center">{full ? "Box is full" : `${b.capacity - b.count} seat${b.capacity - b.count === 1 ? "" : "s"} left`}</div>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-4 text-[11px] text-white/30 text-center">Check in the VIP, then add each guest by name up to the box capacity. Box 2 is permanently reserved.</p>
      </div>
    </div>
  );
}
