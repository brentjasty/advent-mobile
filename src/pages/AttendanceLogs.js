// src/pages/AttendanceLogs.js
// FINAL — LIVE RECENT TIME + CORRECT MARK ABSENT ORDERING
// ✅ Marked Absent moves to TOP
// ✅ Timestamp updates on admin action
// ✅ Fully integrated with Invalidated.js + Validated.js

import React, { useEffect, useMemo, useState } from "react";
import Sidebar from "../components/Sidebar";
import { db } from "../firebase/firebaseConfig";
import {
  collection,
  onSnapshot,
  query,
  doc,
  getDoc,
  where,
  limit,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";

export default function AttendanceLogs() {
  const [logs, setLogs] = useState([]);
  const [filtered, setFiltered] = useState([]);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [ready, setReady] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  /* ================= LOAD CURRENT EVENT ================= */
  useEffect(() => {
    const qRef = query(
      collection(db, "events"),
      where("isCurrent", "==", true),
      limit(1)
    );

    const unsub = onSnapshot(qRef, (snap) => {
      setSelectedEvent(snap.empty ? "All" : snap.docs[0].id);
      setReady(true);
    });

    return () => unsub();
  }, []);

  /* ================= LOAD LOGS ================= */
  useEffect(() => {
    if (!ready || !selectedEvent) return;

    const qRef =
      selectedEvent === "All"
        ? query(collection(db, "attendanceLogs"))
        : query(
            collection(db, "attendanceLogs"),
            where("eventId", "==", selectedEvent)
          );

    const unsub = onSnapshot(qRef, async (snap) => {
      const rows = await Promise.all(
        snap.docs.map(async (d) => {
          const data = d.data();

          let studentID = data.studentID || "—";
          let studentName = data.studentName || "—";

          if (data.userId) {
            const u = await getDoc(doc(db, "users", data.userId));
            if (u.exists()) {
              const ud = u.data();
              studentID = ud.idNumber || studentID;
              studentName =
                ud.fullName ||
                `${ud.firstName ?? ""} ${ud.surname ?? ""}`.trim();
            }
          }

          return { id: d.id, ...data, studentID, studentName };
        })
      );

      // 🔥 SORT BY TIMESTAMP (NEWEST FIRST)
      rows.sort(
        (a, b) => (b.timestamp?.seconds ?? 0) - (a.timestamp?.seconds ?? 0)
      );

      const map = new Map();
      for (const r of rows) {
        const key = `${r.studentID}_${r.eventId}_${
          r.reason === "last_seen"
            ? "review"
            : r.status === "validated"
            ? "validated"
            : "invalidated"
        }`;

        if (!map.has(key)) map.set(key, r);
      }

      setLogs(Array.from(map.values()));
    });

    return () => unsub();
  }, [ready, selectedEvent]);

  /* ================= ADMIN ACTIONS ================= */
  const approveStudent = async (log) => {
    await updateDoc(doc(db, "attendanceLogs", log.id), {
      status: "validated",
      reason: null,
      reviewedAt: serverTimestamp(),
      timestamp: serverTimestamp(), // ✅ move to top
    });
  };

  const markAbsent = async (log) => {
    await updateDoc(doc(db, "attendanceLogs", log.id), {
      status: "invalidated",
      reason: "admin_absent",
      reviewedAt: serverTimestamp(),
      timestamp: serverTimestamp(), // ✅ CRITICAL FIX
    });
  };

  /* ================= FILTERING ================= */
  useEffect(() => {
    let r = [...logs];

    if (search) {
      const t = search.toLowerCase();
      r = r.filter(
        (l) =>
          l.studentID.toLowerCase().includes(t) ||
          l.studentName.toLowerCase().includes(t)
      );
    }

    switch (statusFilter) {
      case "Validated":
        r = r.filter(
          (l) => l.status === "validated" && l.reason !== "last_seen"
        );
        break;
      case "Invalidated":
        r = r.filter((l) => l.status === "invalidated");
        break;
      case "Review":
        r = r.filter((l) => l.reason === "last_seen");
        break;
      default:
        break;
    }

    setFiltered(r);
  }, [logs, search, statusFilter]);

  /* ================= COUNTS ================= */
  const counts = useMemo(
    () => ({
      all: logs.length,
      validated: logs.filter(
        (l) => l.status === "validated" && l.reason !== "last_seen"
      ).length,
      invalidated: logs.filter((l) => l.status === "invalidated").length,
      review: logs.filter((l) => l.reason === "last_seen").length,
    }),
    [logs]
  );

  /* ================= TIME ================= */
  const fmtTime = (ts) =>
    ts?.seconds
      ? new Date(ts.seconds * 1000).toLocaleTimeString("en-PH", {
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        })
      : "—";

  const getLatestValidatedTime = (allLogs, log) => {
    const matches = allLogs.filter(
      (l) =>
        l.studentID === log.studentID &&
        l.eventId === log.eventId &&
        l.status === "validated"
    );
    if (!matches.length) return null;
    return matches.reduce((a, b) =>
      (b.timestamp?.seconds ?? 0) > (a.timestamp?.seconds ?? 0) ? b : a
    ).timestamp;
  };

  const recentActionText = (log) => {
    if (log.reason === "last_seen") {
      const ts = getLatestValidatedTime(logs, log);
      return ts
        ? `Validated at ${fmtTime(ts)}`
        : `Disconnected at ${fmtTime(log.timestamp)}`;
    }

    const t = fmtTime(log.timestamp);
    if (log.reason === "admin_absent") return `Marked Absent at ${t}`;
    if (log.status === "validated") return `Validated at ${t}`;
    if (log.status === "invalidated") return `Invalidated at ${t}`;

    return "—";
  };

  if (!ready) return <div className="p-10">Loading…</div>;

  /* ================= UI ================= */
  return (
    <div className="flex h-screen bg-gray-100 font-poppins">
      <Sidebar />
      <div className="flex-1 p-10 overflow-hidden">
        <h1 className="text-3xl font-bold mb-6">Attendance Logs</h1>

        <input
          className="w-full mb-4 px-4 py-3 rounded-lg border"
          placeholder="Search Student ID, Name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="flex gap-3 mb-6">
          {["All", "Validated", "Invalidated", "Review"].map((f) => (
            <button
              key={f}
              onClick={() => setStatusFilter(f)}
              className={`px-6 py-2 rounded-lg border ${
                statusFilter === f
                  ? f === "Validated"
                    ? "bg-green-500 text-white"
                    : f === "Invalidated"
                    ? "bg-red-500 text-white"
                    : f === "Review"
                    ? "bg-orange-500 text-white"
                    : "bg-gray-500 text-white"
                  : "bg-white"
              }`}
            >
              {f} ({counts[f.toLowerCase()] ?? counts.all})
            </button>
          ))}
        </div>

        <div className="bg-white rounded-xl shadow overflow-x-auto">
          <table className="min-w-[1200px] w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="p-4 text-left">Student ID</th>
                <th className="p-4 text-left">Student Name</th>
                <th className="p-4 text-left">
                  {statusFilter === "Review"
                    ? "Recent Time Validated"
                    : "Time"}
                </th>
                <th className="p-4 text-left">Status</th>
                <th className="p-4 text-left">Reason</th>
                {statusFilter === "Review" && (
                  <>
                    <th className="p-4 text-left">Last Seen</th>
                    <th className="p-4 text-left">Action</th>
                  </>
                )}
              </tr>
            </thead>

            <tbody>
              {filtered.map((l) => (
                <tr key={l.id} className="border-t">
                  <td className="p-4">{l.studentID}</td>
                  <td className="p-4">{l.studentName}</td>
                  <td className="p-4">
                    {statusFilter === "Review"
                      ? recentActionText(l)
                      : fmtTime(l.timestamp)}
                  </td>
                  <td className="p-4">
                    {l.reason === "last_seen" ? (
                      <span className="bg-orange-100 text-orange-700 px-3 py-1 rounded-full text-xs font-semibold">
                        FOR REVIEW
                      </span>
                    ) : l.status === "validated" ? (
                      <span className="bg-green-100 text-green-700 px-3 py-1 rounded-full text-xs font-semibold">
                        Validated
                      </span>
                    ) : (
                      <span className="bg-red-100 text-red-700 px-3 py-1 rounded-full text-xs font-semibold">
                        Invalidated
                      </span>
                    )}
                  </td>
                  <td className="p-4">
                    {l.reason === "admin_absent" && "Marked Absent"}
                    {!l.reason && l.status === "validated" && "Inside Event"}
                  </td>

                  {statusFilter === "Review" && (
                    <>
                      <td className="p-4">{fmtTime(l.lastSeenAt)}</td>
                      <td className="p-4">
                        <div className="flex gap-2">
                          <button
                            onClick={() => approveStudent(l)}
                            className="px-3 py-1 bg-green-500 text-white rounded text-xs"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => markAbsent(l)}
                            className="px-3 py-1 bg-red-500 text-white rounded text-xs"
                          >
                            Mark Absent
                          </button>
                        </div>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
