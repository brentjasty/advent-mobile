// src/pages/Invalidated.js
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

  // users only used to enrich names/IDs/emails
  const [users, setUsers] = useState([]);

  // latest log per (event + user)
  const [latestLogs, setLatestLogs] = useState([]);

  // absents derived from logs only
  const [absents, setAbsents] = useState([]);
  const [filtered, setFiltered] = useState([]);

  const [search, setSearch] = useState("");

  /* -------------------------------------------
     HELPERS: STATUS + REASON
     ABSENT WHEN (latest log):
       - LATE (status === "late" or reason === "late")
       - Outside too long (reason === "outside_timeout")
       - Connection lost too long (status === "system_invalidated")
       - Optional synthetic: no_record / explicit absent
  ------------------------------------------- */
  const isAbsentStatus = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase();

    // validated → PRESENT
    if (status === "validated") return false;

    // LATE = ABSENT
    if (status === "late" || reason === "late") return true;

    // Away for too long outside (ABSENT)
    if (reason === "outside_timeout") return true;

    // Connection lost too long → system invalidated (ABSENT)
    // We treat ANY system_invalidated as connection-lost ABSENT
    if (status === "system_invalidated") return true;

    // synthetic "absent" or no-record from older data
    if (status === "absent") return true;
    if (!status && reason === "no_record") return true;

    // Outside event but can still validate → NOT ABSENT
    if (status === "invalidated" && reason === "outside_venue") {
      return false;
    }

    // Temporary connection lost (connection_lost_temp) → NOT ABSENT
    if (status === "invalidated" && reason === "connection_lost_temp") {
      return false;
    }

    // 🛟 SAFETY: plain invalidated with empty reason
    // In your flow this usually means the student ended up ABSENT
    // (e.g., away for too long and the reason was cleared later).
    if (status === "invalidated" && !reason) {
      return true; // treat as ABSENT (will show "Away for too long")
    }

    // default: not absent
    return false;
  };

  const getReasonLabel = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase();

    // Did not join at all / legacy absent
    if (status === "absent" && reason === "no_record") {
      return "Did not join / no attendance";
    }

    // LATE
    if (reason === "late" || status === "late") {
      return "Late (ABSENT)";
    }

    // Away too long outside
    if (reason === "outside_timeout") {
      return "Away for too long";
    }

    // Connection Lost (ABSENT)
    if (
      status === "system_invalidated" || // any final system invalidated
      reason === "connection_lost" || // explicit reason
      reason === "offline_timeout"
    ) {
      return "Connection Lost (ABSENT)";
    }

    // If it's invalidated with empty reason, we still want a message.
    if (status === "invalidated" && !reason) {
      return "Away for too long";
    }

    // Fallback → generic absent
    return "Absent";
  };

  /* -------------------------------------------
     LOAD EVENTS + CURRENT EVENT
  ------------------------------------------- */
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

    // Load current event & auto-select it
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

  /* -------------------------------------------
     LOAD ALL USERS (for name/ID lookup)
  ------------------------------------------- */
  useEffect(() => {
    async function loadUsers() {
      const snap = await getDocs(collection(db, "users"));
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      setUsers(list);
    }
    loadUsers();
  }, []);

  /* -------------------------------------------
     REAL-TIME ATTENDANCE LOGS
     (latest log per event+user)
  ------------------------------------------- */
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
        const userKey = data.userId || data.studentID || "anonymous";
        const key = `${eventId}_${userKey}`;

        // First time we see this key (ordered desc → latest first)
        if (!latestMap.has(key)) {
          latestMap.set(key, { id: docSnap.id, ...data });
        }
      });

      setLatestLogs(Array.from(latestMap.values()));
    });

    return () => unsub();
  }, []);

  /* -------------------------------------------
     COMPUTE ABSENT LIST (from logs only)
     - ALL: all logs whose latest status is absent
     - Specific event: logs where eventId === selectedEvent AND absent
  ------------------------------------------- */
  useEffect(() => {
    if (!latestLogs || latestLogs.length === 0) {
      setAbsents([]);
      return;
    }

    // user map for enrichment
    const userMap = new Map();
    users.forEach((u) => {
      userMap.set(u.id, u);
    });

    const results = [];

    latestLogs.forEach((log) => {
      if (!isAbsentStatus(log)) return;

      // Filter by selected event
      if (selectedEvent !== "All" && log.eventId !== selectedEvent) return;

      const u = log.userId ? userMap.get(log.userId) : null;

      const studentID =
        log.studentID || u?.idNumber || u?.studentID || "—";

      const studentName =
        log.studentName ||
        u?.displayName ||
        `${u?.firstName ?? ""} ${u?.surname ?? ""}`.trim() ||
        u?.fullName ||
        "User";

      const email = log.email || u?.email || "—";

      results.push({
        ...log,
        studentID,
        studentName,
        email,
      });
    });

    setAbsents(results);
  }, [selectedEvent, latestLogs, users]);

  /* -------------------------------------------
     FORMAT DATE (PH TIME)
  ------------------------------------------- */
  const fmtDate = (ts) => {
    if (!ts) return "—";
    const date = ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts);
    try {
      return new Intl.DateTimeFormat("en-PH", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Manila",
      }).format(date);
    } catch {
      return date.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      });
    }
  };

  /* -------------------------------------------
     FILTERING (search)
  ------------------------------------------- */
  useEffect(() => {
    let results = absents;

    const term = search.toLowerCase();
    if (term) {
      results = results.filter(
        (u) =>
          u.studentID?.toLowerCase().includes(term) ||
          u.studentName?.toLowerCase().includes(term) ||
          (u.email || "—")?.toLowerCase().includes(term)
      );
    }

    setFiltered(results);
  }, [search, absents]);

  const count = useMemo(() => filtered.length, [filtered]);

  /* -------------------------------------------
     DROPDOWN OPTIONS
  ------------------------------------------- */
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

  /* -------------------------------------------
     UI
  ------------------------------------------- */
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
        <div className="flex flex-col md:flex-row md:items-center md:gap-4 mb-6">
          <select
            value={selectedEvent}
            onChange={(e) => setSelectedEvent(e.target.value)}
            className="px-4 py-3 rounded-lg border bg-white text-gray-700 w-full md:w-1/3"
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
            className="px-4 py-3 rounded-lg border bg-white focus:ring-yellow-400 w-full mt-4 md:mt-0"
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
                <th className="px-6 py-3 text-left">Status</th>
              </tr>
            </thead>

            <tbody>
              {filtered.length > 0 ? (
                filtered.map((u) => (
                  <tr key={u.id} className="border-t hover:bg-gray-50">
                    {selectedEvent === "All" && (
                      <td className="px-6 py-3 text-sm text-gray-700">
                        {events.find((e) => e.id === u.eventId)?.title || "—"}
                      </td>
                    )}
                    <td className="px-6 py-3 text-sm">{u.studentID}</td>
                    <td className="px-6 py-3 text-sm">{u.studentName}</td>
                    <td className="px-6 py-3 text-sm">{u.email || "—"}</td>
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
                    No absent students found for this selection.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-gray-400 mt-4">
          * Shows students marked as{" "}
          <span className="font-semibold">ABSENT</span> based on their latest
          attendance log (late, away for too long, or connection lost too
          long). Being temporarily outside the event or having a temporary
          connection issue does NOT appear here.
        </p>
      </div>
    </div>
  );
}
