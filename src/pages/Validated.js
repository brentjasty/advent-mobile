// src/pages/Validated.js
// FINAL — TRUE PRESENT STUDENTS ONLY
// ✅ admin_absent REMOVED from present
// ✅ Matches AttendanceLogs.js + Invalidated.js EXACTLY
// ✅ Latest log per user per event is the source of truth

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

export default function Validated() {
  const [events, setEvents] = useState([]);
  const [currentEvent, setCurrentEvent] = useState(null);
  const [selectedEvent, setSelectedEvent] = useState("All");

  const [users, setUsers] = useState([]);
  const [latestLogs, setLatestLogs] = useState([]);

  const [presents, setPresents] = useState([]);
  const [filtered, setFiltered] = useState([]);

  const [search, setSearch] = useState("");

  /* =====================================================
     HARD ABSENT RULES (MUST MATCH Invalidated.js)
  ===================================================== */
  const isHardAbsent = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase();

    if (status === "validated") return false;

    // late
    if (status === "late" || reason === "late") return true;

    // away too long
    if (reason === "outside_timeout") return true;

    // connection lost (final)
    if (status === "system_invalidated" || reason === "connection_lost")
      return true;

    // ✅ MARKED ABSENT BY ORGANIZER
    if (status === "invalidated" && reason === "admin_absent") return true;

    // legacy
    if (status === "absent") return true;

    // invalidated + no reason (legacy safety)
    if (status === "invalidated" && !reason) return true;

    return false;
  };

  /* =====================================================
     PRESENT RULE (STRICT)
     - Latest log MUST be validated
     - Any hard-absent state EXCLUDES
  ===================================================== */
  const isPresent = (log) => {
    if (isHardAbsent(log)) return false;
    return (log.status || "").toLowerCase() === "validated";
  };

  const getPresentLabel = () => "Attendance Validated";

  /* =====================================================
     LOAD EVENTS + CURRENT EVENT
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
     LOAD USERS
  ===================================================== */
  useEffect(() => {
    async function loadUsers() {
      const snap = await getDocs(collection(db, "users"));
      setUsers(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    }
    loadUsers();
  }, []);

  /* =====================================================
     REALTIME: LATEST LOG PER USER PER EVENT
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
     COMPUTE PRESENT STUDENTS
  ===================================================== */
  useEffect(() => {
    const userMap = new Map(users.map((u) => [u.id, u]));
    const list = [];

    latestLogs.forEach((log) => {
      if (!isPresent(log)) return;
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

    setPresents(list);
  }, [latestLogs, users, selectedEvent]);

  /* =====================================================
     DATE FORMAT
  ===================================================== */
  const fmtDate = (ts) => {
    if (!ts) return "—";
    const d = ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts);
    return new Intl.DateTimeFormat("en-PH", {
      month: "long",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: "Asia/Manila",
    }).format(d);
  };

  /* =====================================================
     SEARCH
  ===================================================== */
  useEffect(() => {
    const term = search.toLowerCase();
    setFiltered(
      presents.filter(
        (l) =>
          l.studentID.toLowerCase().includes(term) ||
          l.studentName.toLowerCase().includes(term) ||
          l.email.toLowerCase().includes(term)
      )
    );
  }, [search, presents]);

  const count = useMemo(() => filtered.length, [filtered]);

  /* =====================================================
     EVENT OPTIONS
  ===================================================== */
  const eventOptions = [];
  if (currentEvent) {
    eventOptions.push({
      id: currentEvent.id,
      title: `⭐・${currentEvent.title}`,
      isCurrent: true,
    });
  }
  eventOptions.push({ id: "All", title: "All Events" });
  events.forEach((e) => {
    if (!currentEvent || e.id !== currentEvent.id) {
      eventOptions.push({ id: e.id, title: e.title });
    }
  });

  /* =====================================================
     UI
  ===================================================== */
  return (
    <div className="flex h-screen bg-gray-100 font-poppins">
      <Sidebar />

      <div className="flex-1 p-10 overflow-y-auto">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-3xl font-semibold text-gray-800">
            Present Students
          </h1>
          <p className="text-green-600 font-semibold text-lg">
            Total: <span className="text-gray-800">{count}</span>
          </p>
        </div>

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

        <div className="bg-white rounded-xl shadow overflow-hidden">
          <table className="min-w-full table-auto">
            <thead className="bg-gray-50">
              <tr>
                {selectedEvent === "All" && (
                  <th className="px-6 py-3 text-left">Event</th>
                )}
                <th className="px-6 py-3 text-left">Student ID</th>
                <th className="px-6 py-3 text-left">Student Name</th>
                <th className="px-6 py-3 text-left">Email</th>
                <th className="px-6 py-3 text-left">Last Updated</th>
                <th className="px-6 py-3 text-left">Status</th>
              </tr>
            </thead>

            <tbody>
              {filtered.length ? (
                filtered.map((u) => (
                  <tr key={u.id} className="border-t hover:bg-gray-50">
                    {selectedEvent === "All" && (
                      <td className="px-6 py-3">
                        {events.find((e) => e.id === u.eventId)?.title || "—"}
                      </td>
                    )}
                    <td className="px-6 py-3">{u.studentID}</td>
                    <td className="px-6 py-3">{u.studentName}</td>
                    <td className="px-6 py-3">{u.email}</td>
                    <td className="px-6 py-3">{fmtDate(u.timestamp)}</td>
                    <td className="px-6 py-3">
                      <span className="px-3 py-1 text-xs font-semibold rounded-full bg-green-100 text-green-700">
                        PRESENT
                      </span>
                      <div className="text-xs text-gray-500 mt-1">
                        {getPresentLabel(u)}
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
                    No present students found for this event.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-gray-400 mt-4">
          * Students marked absent by organizer are immediately removed from
          this list and appear in the Absent Students page.
        </p>
      </div>
    </div>
  );
}
