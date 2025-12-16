// src/pages/Invalidated.js
// FINAL — HARD ABSENTS ONLY
// ✅ Feeds DIRECTLY from AttendanceLogs.js
// ✅ admin_absent = HARD ABSENT
// ✅ Matches Dashboard.js rules EXACTLY
// ✅ No soft invalidations included

import React, { useEffect, useMemo, useState } from "react";
import Sidebar from "../components/Sidebar";
import { db } from "../firebase/firebaseConfig";
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  getDocs,
  where,
  limit,
} from "firebase/firestore";

export default function Invalidated() {
  const [events, setEvents] = useState([]);
  const [currentEvent, setCurrentEvent] = useState(null);
  const [selectedEvent, setSelectedEvent] = useState("All");

  const [users, setUsers] = useState([]);
  const [latestLogs, setLatestLogs] = useState([]);

  // HARD absents only
  const [absents, setAbsents] = useState([]);
  const [filtered, setFiltered] = useState([]);

  const [search, setSearch] = useState("");

  /* =====================================================
     HARD ABSENT RULES — MUST MATCH Dashboard.js
  ===================================================== */
  const isHardAbsent = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase();

    if (status === "validated") return false;

    // LATE = FINAL ABSENT
    if (status === "late" || reason === "late") return true;

    // AWAY TOO LONG
    if (reason === "outside_timeout") return true;

    // CONNECTION LOST (FINAL)
    if (status === "system_invalidated" && reason === "connection_lost")
      return true;

    // ✅ MARKED ABSENT BY ORGANIZER
    if (status === "invalidated" && reason === "admin_absent") return true;

    // Legacy safety
    if (status === "absent") return true;

    // Invalidated with no reason → treat as absent (legacy)
    if (status === "invalidated" && !reason) return true;

    return false;
  };

  /* =====================================================
     REASON LABELS (ADMIN-FRIENDLY)
  ===================================================== */
  const getReasonLabel = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase();

    if (reason === "admin_absent")
      return "Marked ABSENT by Organizer";

    if (status === "late" || reason === "late")
      return "Late (ABSENT)";

    if (reason === "outside_timeout")
      return "Away too long (ABSENT)";

    if (status === "system_invalidated" && reason === "connection_lost")
      return "Connection Lost (ABSENT)";

    return "Absent";
  };

  /* =====================================================
     LOAD EVENTS + AUTO SELECT CURRENT
  ===================================================== */
  useEffect(() => {
    async function loadEvents() {
      const snap = await getDocs(collection(db, "events"));
      setEvents(
        snap.docs.map((d) => ({
          id: d.id,
          title: d.data().title || "Untitled Event",
        }))
      );
    }
    loadEvents();

    const qRef = query(
      collection(db, "events"),
      where("isCurrent", "==", true),
      limit(1)
    );

    const unsub = onSnapshot(qRef, (snap) => {
      if (!snap.empty) {
        const d = snap.docs[0];
        setCurrentEvent({ id: d.id, title: d.data().title });
        setSelectedEvent(d.id);
      } else {
        setSelectedEvent("All");
      }
    });

    return () => unsub();
  }, []);

  /* =====================================================
     LOAD USERS (for ID / NAME / EMAIL)
  ===================================================== */
  useEffect(() => {
    async function loadUsers() {
      const snap = await getDocs(collection(db, "users"));
      setUsers(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }
    loadUsers();
  }, []);

  /* =====================================================
     REAL-TIME: LATEST LOG PER USER PER EVENT
     (Feeds DIRECTLY from AttendanceLogs.js)
  ===================================================== */
  useEffect(() => {
    const qRef = query(
      collection(db, "attendanceLogs"),
      orderBy("timestamp", "desc")
    );

    const unsub = onSnapshot(qRef, (snap) => {
      const map = new Map();

      snap.docs.forEach((d) => {
        const data = d.data();
        const key = `${data.eventId}_${data.userId || data.studentID}`;
        if (!map.has(key)) {
          map.set(key, { id: d.id, ...data });
        }
      });

      setLatestLogs(Array.from(map.values()));
    });

    return () => unsub();
  }, []);

  /* =====================================================
     COMPUTE HARD ABSENTS
  ===================================================== */
  useEffect(() => {
    const userMap = new Map(users.map((u) => [u.id, u]));
    const list = [];

    latestLogs.forEach((log) => {
      if (!isHardAbsent(log)) return;
      if (selectedEvent !== "All" && log.eventId !== selectedEvent) return;

      const u = log.userId ? userMap.get(log.userId) : null;

      list.push({
        ...log,
        studentID:
          log.studentID ||
          u?.idNumber ||
          u?.studentID ||
          "—",
        studentName:
          log.studentName ||
          u?.fullName ||
          `${u?.firstName ?? ""} ${u?.surname ?? ""}`.trim() ||
          "User",
        email: log.email || u?.email || "—",
      });
    });

    setAbsents(list);
  }, [latestLogs, users, selectedEvent]);

  /* =====================================================
     DATE FORMAT (PH)
  ===================================================== */
  const fmtDate = (ts) => {
    if (!ts) return "—";
    const d = ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts);
    return new Intl.DateTimeFormat("en-PH", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Manila",
    }).format(d);
  };

  /* =====================================================
     SEARCH
  ===================================================== */
  useEffect(() => {
    const term = search.toLowerCase();
    setFiltered(
      absents.filter(
        (l) =>
          l.studentID.toLowerCase().includes(term) ||
          l.studentName.toLowerCase().includes(term) ||
          l.email.toLowerCase().includes(term)
      )
    );
  }, [search, absents]);

  const count = useMemo(() => filtered.length, [filtered]);

  /* =====================================================
     UI
  ===================================================== */
  return (
    <div className="flex h-screen bg-gray-100 font-poppins">
      <Sidebar />

      <div className="flex-1 p-10 overflow-y-auto">
        <div className="flex justify-between mb-8">
          <h1 className="text-3xl font-semibold">Absent Students</h1>
          <p className="text-red-600 font-semibold">
            Total: <span className="text-gray-800">{count}</span>
          </p>
        </div>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search Student ID, Name, or Email..."
          className="mb-6 px-4 py-3 rounded-lg border w-full"
        />

        <div className="bg-white rounded-xl shadow overflow-hidden">
          <table className="w-full">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left">Student ID</th>
                <th className="px-6 py-3 text-left">Student Name</th>
                <th className="px-6 py-3 text-left">Email</th>
                <th className="px-6 py-3 text-left">Last Updated</th>
                <th className="px-6 py-3 text-left">Reason</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((u) => (
                <tr key={u.id} className="border-t">
                  <td className="px-6 py-3">{u.studentID}</td>
                  <td className="px-6 py-3">{u.studentName}</td>
                  <td className="px-6 py-3">{u.email}</td>
                  <td className="px-6 py-3">{fmtDate(u.timestamp)}</td>
                  <td className="px-6 py-3">
                    <span className="px-3 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700">
                      ABSENT
                    </span>
                    <div className="text-xs text-gray-500 mt-1">
                      {getReasonLabel(u)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-gray-400 mt-4">
          * Shows ONLY final ABSENT students: Late, Away Too Long, Connection Lost,
          or Marked Absent by Organizer.
        </p>
      </div>
    </div>
  );
}
