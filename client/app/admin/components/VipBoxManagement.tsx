"use client";

import { useEffect, useState, useCallback } from "react";
import { getApiUrl } from "@/config";

interface Guest { passRef: string; guestName: string; homeBox: number; currentBox: number | null; present: boolean; isWalkIn: boolean; }
interface Box { number: number; capacity: number; fixed: boolean; occupants: Guest[]; }
interface Rep { id: string; name: string; username: string; boxes: number[]; active: boolean; }

export default function VipBoxManagement() {
  const [token, setToken] = useState<string | null>(null);
  const [matchLabel, setMatchLabel] = useState("NUSC vs Dempo");
  const [masterToken, setMasterToken] = useState("");
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [newName, setNewName] = useState("");
  const [newBox, setNewBox] = useState<number | "">("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reps, setReps] = useState<Rep[]>([]);
  const [rName, setRName] = useState("");
  const [rUser, setRUser] = useState("");
  const [rBoxes, setRBoxes] = useState<number[]>([]);
  const [cred, setCred] = useState<{ name: string; username: string; password: string; boxes: number[] } | null>(null);
  const [repBusy, setRepBusy] = useState(false);
  const [rPass, setRPass] = useState("");
  const [bulkPass, setBulkPass] = useState("");
  const [bulkText, setBulkText] = useState("");

  useEffect(() => { setToken(localStorage.getItem("admin_token")); }, []);
  const headers = useCallback(() => ({ "Content-Type": "application/json", Authorization: `Bearer ${token}` }), [token]);

  const load = useCallback(async () => {
    if (!token) return;
    setErr(null);
    try {
      const [cfg, g] = await Promise.all([
        fetch(getApiUrl("vip-box/admin/config"), { headers: headers() }).then((r) => r.json()),
        fetch(getApiUrl("vip-box/admin/guests"), { headers: headers() }).then((r) => r.json()),
      ]);
      if (cfg?.success) { setMasterToken(cfg.data.masterToken || ""); setMatchLabel(cfg.data.matchLabel || "NUSC vs Dempo"); }
      else setErr(cfg?.message || "Could not load config.");
      if (g?.success) { setBoxes(g.data.boxes); setGuests(g.data.guests); }
    } catch { setErr("Failed to load VIP box data."); }
  }, [token, headers]);

  useEffect(() => { load(); }, [load]);

  const loadReps = useCallback(async () => {
    if (!token) return;
    try {
      const r = await fetch(getApiUrl("vip-box/admin/reps"), { headers: headers() }).then((x) => x.json());
      if (r?.success) setReps(r.data);
    } catch { /* ignore */ }
  }, [token, headers]);
  useEffect(() => { loadReps(); }, [loadReps]);

  async function api(path: string, method: string, body?: any, ok?: string) {
    setMsg(null); setErr(null);
    try {
      const res = await fetch(getApiUrl(`vip-box/${path}`), { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
      const json = await res.json();
      if (res.ok && json?.success) { if (ok) setMsg(ok); load(); return true; }
      setErr(json?.message || "Action failed."); return false;
    } catch { setErr("Action failed."); return false; }
  }

  if (!token) return <div className="p-6 text-gray-700">Please sign in to the admin dashboard first.</div>;
  const setGuestField = (ref: string, patch: Partial<Guest>) => setGuests((prev) => prev.map((x) => (x.passRef === ref ? { ...x, ...patch } : x)));

  const repUrl = typeof window !== "undefined" ? `${window.location.origin}/vip-box-rep` : "/vip-box-rep";
  const toggleRBox = (n: number) => setRBoxes((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]));
  const shareText = (c: { username: string; password: string; boxes: number[] }) =>
    `VIP Box Console login (${matchLabel})\n\nOpen: ${repUrl}\nUsername: ${c.username}\nPassword: ${c.password}\nYour boxes: ${(c.boxes || []).slice().sort((a, b) => a - b).join(", ") || "—"}\n\nSign in and you'll only see your boxes.`;

  async function createRep() {
    setMsg(null); setErr(null);
    if (!rName.trim() || !rUser.trim()) { setErr("Rep name and username are required."); return; }
    setRepBusy(true);
    try {
      const res = await fetch(getApiUrl("vip-box/admin/reps"), { method: "POST", headers: headers(), body: JSON.stringify({ name: rName.trim(), username: rUser.trim(), boxes: rBoxes, password: rPass.trim() || undefined }) });
      const json = await res.json();
      if (res.ok && json?.success) { setCred({ name: json.data.rep.name, username: json.data.rep.username, password: json.data.password, boxes: json.data.rep.boxes }); setRName(""); setRUser(""); setRBoxes([]); setRPass(""); loadReps(); }
      else setErr(json?.message || "Could not create rep.");
    } catch { setErr("Could not create rep."); }
    finally { setRepBusy(false); }
  }

  async function createBulk() {
    setMsg(null); setErr(null);
    if (!bulkPass.trim()) { setErr("Enter the shared password first."); return; }
    const reps = bulkText.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const parts = l.split(",").map((x) => x.trim());
      return { name: parts[0] || "", username: (parts[1] || "").toLowerCase(), boxes: parts.slice(2).map((x) => Number(x)).filter((n) => Number.isFinite(n)) };
    });
    if (!reps.length) { setErr("Add at least one rep line."); return; }
    setRepBusy(true);
    try {
      const res = await fetch(getApiUrl("vip-box/admin/reps/bulk"), { method: "POST", headers: headers(), body: JSON.stringify({ password: bulkPass.trim(), reps }) });
      const json = await res.json();
      if (res.ok && json?.success) {
        const sk = json.data.skipped || [];
        setMsg(`Created ${json.data.created.length}` + (sk.length ? `, skipped ${sk.length}: ${sk.map((x: { username: string; reason: string }) => `${x.username} (${x.reason})`).join(", ")}` : ""));
        setBulkText(""); loadReps();
      } else setErr(json?.message || "Bulk create failed.");
    } catch { setErr("Bulk create failed."); }
    finally { setRepBusy(false); }
  }

  async function resetRepPw(id: string) {
    setMsg(null); setErr(null);
    try {
      const res = await fetch(getApiUrl(`vip-box/admin/reps/${id}/reset-password`), { method: "POST", headers: headers() });
      const json = await res.json();
      if (res.ok && json?.success) setCred({ name: json.data.rep.name, username: json.data.rep.username, password: json.data.password, boxes: json.data.rep.boxes });
      else setErr(json?.message || "Could not reset password.");
    } catch { setErr("Could not reset password."); }
  }

  async function saveRep(id: string, patch: Record<string, unknown>, ok?: string) {
    setMsg(null); setErr(null);
    try {
      const res = await fetch(getApiUrl(`vip-box/admin/reps/${id}`), { method: "PUT", headers: headers(), body: JSON.stringify(patch) });
      const json = await res.json();
      if (res.ok && json?.success) { if (ok) setMsg(ok); loadReps(); } else setErr(json?.message || "Action failed.");
    } catch { setErr("Action failed."); }
  }

  async function removeRep(id: string) {
    setMsg(null); setErr(null);
    try {
      const res = await fetch(getApiUrl(`vip-box/admin/reps/${id}`), { method: "DELETE", headers: headers() });
      const json = await res.json();
      if (res.ok && json?.success) { setMsg("Rep removed"); loadReps(); } else setErr(json?.message || "Action failed.");
    } catch { setErr("Action failed."); }
  }



  return (
    <div className="p-4 md:p-6">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-2xl font-bold text-gray-900">VIP Boxes — {matchLabel}</h1>
        <div className="flex gap-2 flex-wrap">
          <a href="/vip-box-passes" target="_blank" className="px-4 py-2 rounded-xl bg-gray-900 text-white text-sm font-semibold">Master QR (print)</a>
          <a href="/vip-box-scanner" target="_blank" className="px-4 py-2 rounded-xl border border-gray-300 text-sm font-semibold text-gray-700">Rep console</a>
          <a href="/vip-box-rep" target="_blank" className="px-4 py-2 rounded-xl border border-gray-300 text-sm font-semibold text-gray-700">Rep login page</a>
          <button onClick={() => confirm("Reset seating + arrivals for a new match? (roster + QR kept)") && api("admin/reset", "POST", { clearWalkIns: true }, "Reset done")} className="px-4 py-2 rounded-xl border border-gray-300 text-sm font-semibold text-gray-700">Reset for new match</button>
        </div>
      </div>
      {err && <p className="mt-3 text-red-600 text-sm">{err}</p>}
      {msg && <p className="mt-3 text-emerald-600 text-sm">{msg}</p>}
      {masterToken && <p className="mt-2 text-xs text-gray-400">One master QR for all boxes, reusable every match. Code: <span className="font-mono">{masterToken}</span></p>}

      {/* Live board */}
      <h2 className="text-lg font-semibold mt-6 mb-2 text-gray-900">Live allocation</h2>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {boxes.map((b) => (
          <div key={b.number} className={`rounded-xl border p-3 ${b.occupants.length >= b.capacity ? "border-red-300 bg-red-50" : "border-gray-200 bg-white"}`}>
            <div className="flex items-center justify-between">
              <div className="font-bold text-gray-900">Box {b.number}</div>
              <div className="text-xs text-gray-400">{b.occupants.length}/{b.capacity}{b.fixed ? " · fixed" : ""}</div>
            </div>
            <div className="mt-2 text-sm text-gray-700 min-h-[20px]">{b.occupants.length ? b.occupants.map((o) => o.guestName).join(", ") : <span className="text-gray-300">empty</span>}</div>
          </div>
        ))}
      </div>

      {/* Add guest */}
      <div className="mt-6 flex items-center gap-2 flex-wrap">
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New guest name" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
        <select value={newBox} onChange={(e) => setNewBox(e.target.value ? Number(e.target.value) : "")} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">
          <option value="">Home box…</option>
          {boxes.map((b) => <option key={b.number} value={b.number}>Box {b.number}</option>)}
        </select>
        <button onClick={() => { if (newName.trim() && newBox) { api("admin/guest", "POST", { guestName: newName.trim(), homeBox: newBox }, "Guest added"); setNewName(""); setNewBox(""); } }} className="px-4 py-2 rounded-lg bg-gray-900 text-white text-sm font-semibold">Add guest to roster</button>
      </div>

      {/* Roster */}
      <h2 className="text-lg font-semibold mt-8 mb-2 text-gray-900">Guest roster ({guests.length})</h2>
      <div className="overflow-x-auto rounded-xl border border-gray-200">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-500"><tr>
            <th className="text-left p-2">Guest</th><th className="text-left p-2">Home box</th><th className="text-left p-2">Status</th><th className="p-2"></th>
          </tr></thead>
          <tbody>
            {guests.map((g) => (
              <tr key={g.passRef} className="border-t border-gray-100">
                <td className="p-2"><input value={g.guestName} onChange={(e) => setGuestField(g.passRef, { guestName: e.target.value })} className="w-48 rounded border border-gray-300 px-2 py-1 text-gray-900" />{g.isWalkIn ? <span className="text-[10px] text-amber-600 ml-1">walk-in</span> : ""}</td>
                <td className="p-2"><input type="number" value={g.homeBox} onChange={(e) => setGuestField(g.passRef, { homeBox: Number(e.target.value) })} className="w-16 rounded border border-gray-300 px-2 py-1 text-gray-900" /></td>
                <td className="p-2 text-gray-700">{g.present && g.currentBox ? `In Box ${g.currentBox}` : "Not arrived"}</td>
                <td className="p-2 flex gap-1">
                  <button onClick={() => api(`admin/guest/${encodeURIComponent(g.passRef)}`, "PUT", { guestName: g.guestName, homeBox: g.homeBox }, "Saved")} className="px-3 py-1 rounded-lg bg-gray-900 text-white text-xs">Save</button>
                  <button onClick={() => confirm(`Delete ${g.guestName}?`) && api(`admin/guest/${encodeURIComponent(g.passRef)}`, "DELETE", undefined, "Deleted")} className="px-3 py-1 rounded-lg border border-gray-300 text-gray-600 text-xs">Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Reps & logins */}
      <h2 className="text-lg font-semibold mt-8 mb-2 text-gray-900">Reps &amp; logins</h2>
      <p className="text-xs text-gray-500 mb-3">Create a login per rep, assign their boxes, then share the username + password. Reps sign in at <span className="font-mono">/vip-box-rep</span> and only see their own boxes.</p>

      <div className="rounded-xl border border-gray-200 p-3 mb-4">
        <div className="text-sm font-semibold text-gray-800 mb-2">Add a rep</div>
        <div className="flex flex-wrap items-center gap-2">
          <input value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Rep name" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <input value={rUser} onChange={(e) => setRUser(e.target.value.toLowerCase())} placeholder="username" autoCapitalize="none" className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono" />
          <input value={rPass} onChange={(e) => setRPass(e.target.value)} placeholder="password (optional)" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <button onClick={createRep} disabled={repBusy} className="px-4 py-2 rounded-lg bg-gray-900 text-white text-sm font-semibold disabled:opacity-50">{repBusy ? "Creating…" : "Create & get password"}</button>
        </div>
        <div className="mt-2 text-xs text-gray-500">Assign boxes:</div>
        <div className="mt-1 flex flex-wrap gap-1">
          {boxes.map((b) => (
            <button key={b.number} type="button" onClick={() => toggleRBox(b.number)} className={`px-2.5 py-1 rounded-lg text-xs border ${rBoxes.includes(b.number) ? "bg-amber-500 border-amber-500 text-black font-semibold" : "border-gray-300 text-gray-600"}`}>Box {b.number}</button>
          ))}
        </div>
      </div>

      {/* Bulk add (shared password) */}
      <div className="rounded-xl border border-gray-200 p-3 mb-4">
        <div className="text-sm font-semibold text-gray-800 mb-2">Bulk add (shared password)</div>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <input value={bulkPass} onChange={(e) => setBulkPass(e.target.value)} placeholder="Shared password for all reps" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <button onClick={createBulk} disabled={repBusy} className="px-4 py-2 rounded-lg bg-gray-900 text-white text-sm font-semibold disabled:opacity-50">{repBusy ? "Creating…" : "Create all"}</button>
        </div>
        <textarea value={bulkText} onChange={(e) => setBulkText(e.target.value)} rows={6} placeholder={"One rep per line:  Name, username, box\nFirstname, firstname, 1"} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono" />
        <p className="text-[11px] text-gray-400 mt-1">Per line: <span className="font-mono">Name, username, box</span>. Multiple boxes: add more numbers (<span className="font-mono">Sam, sam, 1, 2</span>). Existing usernames are skipped. All get the shared password above.</p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-500"><tr>
            <th className="text-left p-2">Rep</th><th className="text-left p-2">Username</th><th className="text-left p-2">Boxes</th><th className="text-left p-2">Status</th><th className="p-2"></th>
          </tr></thead>
          <tbody>
            {reps.map((r) => (
              <tr key={r.id} className="border-t border-gray-100 align-top">
                <td className="p-2 text-gray-900">{r.name}</td>
                <td className="p-2 font-mono text-gray-700">{r.username}</td>
                <td className="p-2">
                  <div className="flex flex-wrap gap-1 max-w-[260px]">
                    {boxes.map((b) => {
                      const on = r.boxes.includes(b.number);
                      return <button key={b.number} onClick={() => saveRep(r.id, { boxes: on ? r.boxes.filter((x) => x !== b.number) : [...r.boxes, b.number] }, "Boxes updated")} className={`px-2 py-0.5 rounded text-[11px] border ${on ? "bg-amber-500 border-amber-500 text-black font-semibold" : "border-gray-300 text-gray-400"}`}>{b.number}</button>;
                    })}
                  </div>
                </td>
                <td className="p-2">{r.active ? <span className="text-emerald-600">Active</span> : <span className="text-gray-400">Disabled</span>}</td>
                <td className="p-2">
                  <div className="flex flex-wrap gap-1 justify-end">
                    <button onClick={() => resetRepPw(r.id)} className="px-2 py-1 rounded-lg border border-gray-300 text-gray-600 text-xs">Reset password</button>
                    <button onClick={() => saveRep(r.id, { active: !r.active }, "Updated")} className="px-2 py-1 rounded-lg border border-gray-300 text-gray-600 text-xs">{r.active ? "Disable" : "Enable"}</button>
                    <button onClick={() => { if (confirm(`Remove ${r.name}?`)) removeRep(r.id); }} className="px-2 py-1 rounded-lg border border-red-200 text-red-500 text-xs">Remove</button>
                  </div>
                </td>
              </tr>
            ))}
            {reps.length === 0 && <tr><td colSpan={5} className="p-3 text-gray-400 text-center">No reps yet. Add one above.</td></tr>}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-gray-400 mt-3">Reps open the console via the master QR, then check in / move guests across boxes (capacity-enforced). Pre-load the full roster here; walk-ins can be added live.</p>

      {cred && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-4" onClick={() => setCred(null)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-gray-900">Login for {cred.name}</h3>
            <p className="text-xs text-gray-500 mt-1">Save or send this now — the password isn&apos;t shown again. You can reset it anytime.</p>
            <div className="mt-3 rounded-xl bg-gray-50 border border-gray-200 p-3 text-sm font-mono text-gray-800 break-all">
              <div>Open: {repUrl}</div>
              <div>User: {cred.username}</div>
              <div>Pass: {cred.password}</div>
              <div>Boxes: {(cred.boxes || []).slice().sort((a, b) => a - b).join(", ") || "—"}</div>
            </div>
            <div className="mt-3 flex gap-2">
              <button onClick={() => { navigator.clipboard?.writeText(shareText(cred)); setMsg("Credentials copied"); }} className="flex-1 px-3 py-2 rounded-lg bg-gray-900 text-white text-sm font-semibold">Copy</button>
              <a href={`https://wa.me/?text=${encodeURIComponent(shareText(cred))}`} target="_blank" rel="noreferrer" className="flex-1 text-center px-3 py-2 rounded-lg bg-emerald-500 text-white text-sm font-semibold">WhatsApp</a>
            </div>
            <button onClick={() => setCred(null)} className="w-full mt-2 px-3 py-2 rounded-lg border border-gray-300 text-gray-600 text-sm">Done</button>
          </div>
        </div>
      )}

    </div>
  );
}
