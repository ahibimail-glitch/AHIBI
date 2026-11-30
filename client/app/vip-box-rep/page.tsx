"use client";

import { useEffect, useState, useCallback } from "react";
import { getApiUrl } from "@/config";

interface Guest { passRef: string; guestName: string; homeBox: number; currentBox: number | null; present: boolean; isWalkIn: boolean; }
interface Box { number: number; capacity: number; fixed: boolean; occupants: Guest[]; }
interface RepInfo { id: string; name: string; username: string; boxes: number[]; active: boolean; }
interface Board { matchLabel: string; boxes: Box[]; guests: Guest[]; myBoxes: number[]; rep?: RepInfo; }

const TOKEN_KEY = "vipbox_rep_token";

export default function VipRepConsolePage() {
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [data, setData] = useState<Board | null>(null);
  const [repName, setRepName] = useState<string>("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newBox, setNewBox] = useState<number | "">("");

  useEffect(() => { setToken(localStorage.getItem(TOKEN_KEY)); }, []);

  const signOut = useCallback(() => { localStorage.removeItem(TOKEN_KEY); setToken(null); setData(null); }, []);

  const loadBoard = useCallback(async (tkn: string) => {
    setErr(null);
    try {
      const res = await fetch(getApiUrl("vip-box/rep/board"), { headers: { Authorization: `Bearer ${tkn}` } });
      if (res.status === 401) { localStorage.removeItem(TOKEN_KEY); setToken(null); setData(null); return; }
      const json = await res.json();
      if (json?.success) { setData(json.data); if (json.data?.rep?.name) setRepName(json.data.rep.name); }
      else setErr(json?.message || "Could not load your boxes.");
    } catch { setErr("Could not load your boxes."); }
  }, []);

  useEffect(() => { if (token) loadBoard(token); }, [token, loadBoard]);

  async function login() {
    setLoginErr(null); setLoggingIn(true);
    try {
      const res = await fetch(getApiUrl("vip-box/rep/login"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: username.trim(), password }) });
      const json = await res.json();
      if (res.ok && json?.success && json.data?.token) {
        localStorage.setItem(TOKEN_KEY, json.data.token);
        setToken(json.data.token); setData(json.data); if (json.data?.rep?.name) setRepName(json.data.rep.name);
        setPassword("");
      } else setLoginErr(json?.message || "Login failed.");
    } catch { setLoginErr("Login failed."); }
    finally { setLoggingIn(false); }
  }

  async function act(path: string, body: Record<string, unknown>, okMsg?: string) {
    if (!token) return;
    setErr(null); setMsg(null);
    try {
      const res = await fetch(getApiUrl(`vip-box/rep/${path}`), { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
      if (res.status === 401) { signOut(); return; }
      const json = await res.json();
      if (res.ok && json?.success) { setData(json.data); if (okMsg) setMsg(okMsg); }
      else setErr(json?.message || "Action failed.");
    } catch { setErr("Action failed."); }
  }

  const boxFull = (b: Box, g: Guest) => b.occupants.filter((o) => o.passRef !== g.passRef).length >= b.capacity;

  if (!token) {
    return (
      <div className="min-h-screen bg-neutral-950 text-white flex items-center justify-center px-6">
        <div className="w-full max-w-sm">
          <h1 className="text-xl font-bold">VIP Box — Rep Login</h1>
          <p className="text-white/50 text-sm mt-1">Sign in with the username and password you were given.</p>
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" autoCapitalize="none" autoCorrect="off" className="w-full mt-4 rounded-lg bg-black/40 border border-white/20 px-3 py-2" />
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
          <p className="text-white/60">Loading your boxes…</p>
          {err && <p className="mt-3 text-red-400">{err}</p>}
          <button onClick={signOut} className="mt-4 text-xs text-white/50 underline">Sign out</button>
        </div>
      </div>
    );
  }

  const noBoxes = !data.myBoxes || data.myBoxes.length === 0;

  return (
    <div className="min-h-screen bg-neutral-950 text-white px-4 py-6">
      <div className="max-w-md mx-auto">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold">{data.matchLabel} — VIP</h1>
            <p className="text-[11px] text-white/50">{repName ? `${repName} · ` : ""}Boxes: {data.myBoxes.join(", ") || "none assigned"}</p>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={() => token && loadBoard(token)} className="text-xs text-white/50 underline">Refresh</button>
            <button onClick={signOut} className="text-xs text-white/50 underline">Sign out</button>
          </div>
        </div>
        {err && <p className="mt-3 text-red-400">{err}</p>}
        {msg && <p className="mt-3 text-emerald-400">{msg}</p>}

        {noBoxes && <p className="mt-6 text-white/60 text-sm">No boxes are assigned to you yet. Ask the admin to assign your boxes, then refresh.</p>}

        {!noBoxes && (
          <>
            {/* Box summary */}
            <div className="grid grid-cols-2 gap-2 mt-4">
              {data.boxes.map((b) => (
                <div key={b.number} className={`rounded-xl border p-2 ${b.occupants.length >= b.capacity ? "border-red-500/40 bg-red-500/5" : "border-white/15 bg-white/5"}`}>
                  <div className="flex justify-between"><span className="font-bold">Box {b.number}</span><span className="text-xs text-white/50">{b.occupants.length}/{b.capacity}{b.fixed ? " · fixed" : ""}</span></div>
                  <div className="text-[11px] text-white/60 mt-1 min-h-[14px]">{b.occupants.map((o) => o.guestName).join(", ")}</div>
                </div>
              ))}
            </div>

            {/* Add walk-in */}
            <div className="mt-5 rounded-xl border border-white/15 p-3">
              <div className="text-sm font-semibold mb-2">+ Add guest (walk-in)</div>
              <div className="flex gap-2">
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Guest name" className="flex-1 rounded-lg bg-black/40 border border-white/20 px-3 py-2" />
                <select value={newBox} onChange={(e) => setNewBox(e.target.value ? Number(e.target.value) : "")} className="rounded-lg bg-black/40 border border-white/20 px-2 py-2 text-sm">
                  <option value="">Box…</option>
                  {data.boxes.map((b) => <option key={b.number} value={b.number} disabled={b.occupants.length >= b.capacity}>Box {b.number} ({b.occupants.length}/{b.capacity})</option>)}
                </select>
                <button onClick={() => { if (newName.trim() && newBox) { act("add-guest", { name: newName.trim(), toBox: newBox }, "Guest added"); setNewName(""); setNewBox(""); } }} className="px-4 rounded-lg bg-amber-500 text-black font-semibold">Add</button>
              </div>
            </div>

            {/* Guest roster */}
            <div className="mt-5 space-y-2">
              {data.guests.map((g) => (
                <div key={g.passRef} className="rounded-xl border border-white/15 bg-white/5 p-3 flex items-center gap-2">
                  <div className="flex-1">
                    <div className="font-semibold">{g.guestName}{g.isWalkIn ? <span className="text-[10px] text-amber-400 ml-1">walk-in</span> : ""}</div>
                    <div className="text-[11px] text-white/50">home box {g.homeBox} · {g.present && g.currentBox ? `in Box ${g.currentBox}` : "not arrived"}</div>
                  </div>
                  <select value={g.present && g.currentBox ? String(g.currentBox) : ""}
                    onChange={(e) => act("assign", { passRef: g.passRef, toBox: e.target.value ? Number(e.target.value) : null, present: !!e.target.value })}
                    className="rounded-lg bg-black/40 border border-white/20 px-2 py-2 text-sm">
                    <option value="">Not arrived</option>
                    {data.boxes.map((b) => <option key={b.number} value={b.number} disabled={boxFull(b, g)}>Box {b.number} ({b.occupants.length}/{b.capacity})</option>)}
                  </select>
                  <button onClick={() => act("remove-guest", { passRef: g.passRef }, "Removed")} className="w-8 h-8 rounded-lg border border-white/20 text-white/50" title="Remove / unseat">×</button>
                </div>
              ))}
              {data.guests.length === 0 && <p className="text-white/40 text-sm">No guests in your boxes yet.</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
