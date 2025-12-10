// src/pages/Invalidated.js
// FULLY UPDATED TO MATCH FINAL DASHBOARD.JS STATUS/REASON LOGIC

import React, { useEffect, useMemo, useState } from "react";
import Sidebar from "../components/Sidebar";
import { db } from "../firebase/firebaseConfig";
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  getDoc,
  doc,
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

  // Only contains TRUE absents (hard absents only)
  const [absents, setAbsents] = useState([]);
  const [filtered, setFiltered] = useState([]);

  const [search, setSearch] = useState("");

  /* ---------------------------------------------------
    HARD ABSENT RULES (must match Dashboard.js EXACTLY)
    HARD ABSENT WHEN:
    - status === "late"                  → Late (ABSENT)
    - reason === "late"
    - reason === "outside_timeout"      → Away too long (ABSENT)
    - status === "system_invalidated"   → Connection Lost (ABSENT)
    - reason === "connection_lost"
    - status === "absent"               → legacy support
    - invalidated + reason missing      → treat as ABSENT (safety)
  --------------------------------------------------- */

  const isHardAbsent = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase();

    if (status === "validated") return false;

    // late = absent
    if (status === "late" || reason === "late") return true;

    // away too long
    if (reason === "outside_timeout") return true;

    // system invalidated (connection lost too long)
    if (status === "system_invalidated") return true;
    if (reason === "connection_lost") return true;

    // legacy absent or missing reason after invalidation
    if (status === "absent") return true;

    // plain invalidated with no reason → hard absent safety
    if (status === "invalidated" && !reason) return true;

    // NOT HARD ABSENT:
    // - outside_venue (can still validate)
    // - connection_lost_temp (temporary)
    return false;
  };

  /* ---------------------------------------------------
    STATUS REASON LABELS
    (Matches FINAL Dashboard.js)
  --------------------------------------------------- */
  const getReasonLabel = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase();

    if (reason === "late" || status === "late") return "Late (ABSENT)";
    if (reason === "outside_timeout") return "Away for too long (ABSENT)";

    if (status === "system_invalidated" || reason === "connection_lost") {
      return "Connection Lost (ABSENT)";
    }

    if (status === "absent" && reason === "no_record") {
      return "Did not join / No record";
    }

    // plain invalidated + no reason → treat as away too long
    if (status === "invalidated" && !reason) return "Away for too long (ABSENT)";

    return "Absent";
  };

  /* ---------------------------------------------------
    LOAD EVENTS + CURRENT EVENT
  --------------------------------------------------- */
  useEffect(() => {
    async function loadEvents() {
      const snap = await getDocs(collection(db, "events"));
      const list = snap.docs.map((d) => ({
        id: d.id,
        title: d.data().title || "Untitled Event",
      }));
      setEvents(list);
    }
    loadEvents();

    // auto select current event
    const qRef = query(
      collection(db, "events"),
      where("isCurrent", "==", true),
      limit(1)
    );

    const unsub = onSnapshot(qRef, (snap) => {
      if (!snap.empty) {
        const d = snap.docs[0];
        const ce = { id: d.id, title: d.data().title };
        setCurrentEvent(ce);
        setSelectedEvent(ce.id);
      } else {
        setSelectedEvent("All");
      }
    });

    return () => unsub();
  }, []);

  /* ---------------------------------------------------
    LOAD USERS (for name / ID / email mapping)
  --------------------------------------------------- */
  useEffect(() => {
    async function loadUsers() {
      const snap = await getDocs(collection(db, "users"));
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setUsers(list);
    }
    loadUsers();
  }, []);

  /* ---------------------------------------------------
    REALTIME: Latest log per user per event
  --------------------------------------------------- */
  useEffect(() => {
    const qRef = query(
      collection(db, "attendanceLogs"),
      orderBy("timestamp", "desc")
    );

    const unsub = onSnapshot(qRef, (snap) => {
      const latestMap = new Map();

      snap.docs.forEach((docSnap) => {
        const data = docSnap.data();
        const eventId = data.eventId || "none";
        const userKey = data.userId || data.studentID || "unknown";
        const key = `${eventId}_${userKey}`;

        if (!latestMap.has(key)) {
          latestMap.set(key, { id: docSnap.id, ...data });
        }
      });

      setLatestLogs(Array.from(latestMap.values()));
    });

    return () => unsub();
  }, []);

  /* ---------------------------------------------------
    COMPUTE HARD ABSENTS
  --------------------------------------------------- */
  useEffect(() => {
    if (!latestLogs.length) {
      setAbsents([]);
      return;
    }

    const userMap = new Map();
    users.forEach((u) => userMap.set(u.id, u));

    const list = [];

    latestLogs.forEach((log) => {
      // Skip NON-ABSENTS
      if (!isHardAbsent(log)) return;

      // Filter by event selection
      if (selectedEvent !== "All" && log.eventId !== selectedEvent) return;

      const userDoc = log.userId ? userMap.get(log.userId) : null;

      const studentID =
        log.studentID ||
        userDoc?.idNumber ||
        userDoc?.studentID ||
        "—";

      const studentName =
        log.studentName ||
        userDoc?.displayName ||
        `${userDoc?.firstName ?? ""} ${userDoc?.surname ?? ""}`.trim() ||
        userDoc?.fullName ||
        "User";

      const email = log.email || userDoc?.email || "—";

      list.push({
        ...log,
        studentID,
        studentName,
        email,
      });
    });

    setAbsents(list);
  }, [selectedEvent, latestLogs, users]);

  /* ---------------------------------------------------
    PH DATE FORMAT
  --------------------------------------------------- */
  const fmtDate = (ts) => {
    if (!ts) return "—";
    const date = ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts);

    try {
      return new Intl.DateTimeFormat("en-PH", {
        month: "long",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Manila",
      }).format(date);
    } catch {
      return date.toLocaleString();
    }
  };

  /* ---------------------------------------------------
    SEARCH FILTER
  --------------------------------------------------- */
  useEffect(() => {
    let results = absents;

    const term = search.toLowerCase();
    if (term) {
      results = results.filter(
        (l) =>
          l.studentID?.toLowerCase().includes(term) ||
          l.studentName?.toLowerCase().includes(term) ||
          (l.email || "—")?.toLowerCase().includes(term)
      );
    }

    setFiltered(results);
  }, [search, absents]);

  const count = useMemo(() => filtered.length, [filtered]);

  /* ---------------------------------------------------
    EVENT DROPDOWN OPTIONS
  --------------------------------------------------- */
  const eventOptions = [];

  if (currentEvent) {
    eventOptions.push({
      id: currentEvent.id,
      title: `⭐・${currentEvent.title}`,
      isCurrent: true,
    });
  }

  eventOptions.push({ id: "All", title: "All Events" });

  events.forEach((ev) => {
    if (!currentEvent || ev.id !== currentEvent.id) {
      eventOptions.push({ id: ev.id, title: ev.title });
    }
  });

  /* ---------------------------------------------------
    UI
  --------------------------------------------------- */
  return (
    <div className="flex h-screen bg-gray-100 font-poppins">
      <Sidebar />

      <div className="flex-1 p-10 overflow-y-auto">
        {/* HEADER */}
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-3xl font-semibold text-gray-800">
            Absent Students
          </h1>

          <p className="text-red-600 font-semibold text-lg">
            Total: <span className="text-gray-800">{count}</span>
          </p>
        </div>

        {/* FILTERS */}
        <div className="flex flex-col md:flex-row gap-4 mb-6">
          <select
            value={selectedEvent}
            onChange={(e) => setSelectedEvent(e.target.value)}
            className="px-4 py-3 rounded-lg border bg-white"
          >
            {eventOptions.map((ev) => (
              <option
                key={ev.id}
                value={ev.id}
                style={ev.isCurrent ? { fontWeight: "bold" } : {}}
              >
                {ev.title}
              </option>
            ))}
          </select>

          <input
            type="text"
            placeholder="Search Student ID, Name, or Email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="px-4 py-3 rounded-lg border bg-white flex-1"
          />
        </div>

        {/* TABLE */}
        <div className="bg-white rounded-xl shadow overflow-hidden">
          <table className="min-w-full table-auto">
            <thead className="bg-gray-50 text-gray-700 text-sm font-semibold">
              <tr>
                {selectedEvent === "All" && (
                  <th className="px-6 py-3 text-left">Event</th>
                )}
                <th className="px-6 py-3 text-left">Student ID</th>
                <th className="px-6 py-3 text-left">Student Name</th>
                <th className="px-6 py-3 text-left">Email</th>
                <th className="px-6 py-3 text-left">Last Updated</th>
                <th className="px-6 py-3 text-left">Reason</th>
              </tr>
            </thead>

            <tbody>
              {filtered.length > 0 ? (
                filtered.map((u) => (
                  <tr key={u.id} className="border-t hover:bg-gray-50">
                    {selectedEvent === "All" && (
                      <td className="px-6 py-3 text-sm">
                        {events.find((e) => e.id === u.eventId)?.title || "—"}
                      </td>
                    )}
                    <td className="px-6 py-3 text-sm">{u.studentID}</td>
                    <td className="px-6 py-3 text-sm">{u.studentName}</td>
                    <td className="px-6 py-3 text-sm">{u.email}</td>
                    <td className="px-6 py-3 text-sm">
                      {fmtDate(u.timestamp)}
                    </td>

                    <td className="px-6 py-3">
                      <span className="px-3 py-1 text-xs font-semibold rounded-full bg-red-100 text-red-700">
                        ABSENT
                      </span>
                      <div className="text-xs text-gray-500 mt-1">
                        {getReasonLabel(u)}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={selectedEvent === "All" ? 6 : 5}
                    className="px-6 py-10 text-center text-gray-500 italic"
                  >
                    No absent students found for this event.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-gray-400 mt-4">
          * This list shows ONLY hard ABSENT students: Late, Connection Lost,
          and Away Too Long. Temporary invalidations (outside venue or temp
          connection lost) do NOT appear here.
        </p>
      </div>
    </div>
  );
}
