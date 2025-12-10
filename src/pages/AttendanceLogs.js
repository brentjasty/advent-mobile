// src/pages/AttendanceLogs.js
// FULLY UPDATED TO MATCH NEW ATTENDANCE SYSTEM (VALIDATED, INVALIDATED, LATE, SYSTEM_INVALIDATED, REASONS)

import React, { useEffect, useMemo, useState } from "react";
import Sidebar from "../components/Sidebar";
import { db } from "../firebase/firebaseConfig";
import {
  collection,
  onSnapshot,
  query,
  doc,
  getDoc,
  getDocs,
  where,
  limit,
} from "firebase/firestore";

export default function AttendanceLogs() {
  const [logs, setLogs] = useState([]);
  const [filtered, setFiltered] = useState([]);

  const [events, setEvents] = useState([]);
  const [currentEvent, setCurrentEvent] = useState(null);
  const [selectedEvent, setSelectedEvent] = useState(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [ready, setReady] = useState(false);

  // ======================================================
  // LOAD EVENTS + AUTO SELECT CURRENT EVENT
  // ======================================================
  useEffect(() => {
    async function loadEvents() {
      const snap = await getDocs(collection(db, "events"));
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      setEvents(list);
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
        const ce = { id: d.id, title: d.data().title };
        setCurrentEvent(ce);
        setSelectedEvent(ce.id);
      } else {
        setSelectedEvent("All");
      }
      setReady(true);
    });

    return () => unsub();
  }, []);

  // ======================================================
  // LOAD ATTENDANCE LOGS LIVE + DEDUPLICATE
  // ======================================================
  useEffect(() => {
    if (!ready || selectedEvent == null) return;

    let qRef = null;

    if (selectedEvent === "All") {
      qRef = query(collection(db, "attendanceLogs"));
    } else {
      qRef = query(
        collection(db, "attendanceLogs"),
        where("eventId", "==", selectedEvent)
      );
    }

    const unsub = onSnapshot(qRef, async (snap) => {
      const list = await Promise.all(
        snap.docs.map(async (d) => {
          const data = d.data();

          let studentID = data.studentID || "—";
          let studentName = data.studentName || "—";

          if (data.userId) {
            try {
              const ref = doc(db, "users", data.userId);
              const userDoc = await getDoc(ref);
              if (userDoc.exists()) {
                const ud = userDoc.data();
                studentID = ud.idNumber || ud.studentID || studentID;
                studentName =
                  ud.displayName ||
                  `${ud.firstName ?? ""} ${ud.surname ?? ""}`.trim() ||
                  ud.fullName ||
                  studentName;
              }
            } catch {}
          }

          return { id: d.id, ...data, studentID, studentName };
        })
      );

      // Sort newest first
      const sorted = list.slice().sort((a, b) => {
        const ta = a.timestamp?.seconds
          ? a.timestamp.seconds
          : a.timestamp instanceof Date
          ? a.timestamp.getTime() / 1000
          : 0;

        const tb = b.timestamp?.seconds
          ? b.timestamp.seconds
          : b.timestamp instanceof Date
          ? b.timestamp.getTime() / 1000
          : 0;

        return tb - ta;
      });

      // Deduplicate (1 validated + 1 invalidated per user/event/day)
      const seen = new Set();
      const unique = [];

      for (const log of sorted) {
        let dateKey = "no_date";
        if (log.timestamp) {
          const dateObj = log.timestamp?.seconds
            ? new Date(log.timestamp.seconds * 1000)
            : new Date(log.timestamp);
          if (!isNaN(dateObj.getTime())) {
            dateKey = dateObj.toISOString().split("T")[0];
          }
        }

        const userKey = log.userId || log.studentID || "no_user";
        const eventKey = log.eventId || "no_event";

        const statusGroup =
          (log.status || "").toLowerCase() === "validated"
            ? "validated"
            : "invalidated";

        const key = `${userKey}_${eventKey}_${dateKey}_${statusGroup}`;

        if (!seen.has(key)) {
          seen.add(key);
          unique.push(log);
        }
      }

      setLogs(unique);
    });

    return () => unsub();
  }, [ready, selectedEvent]);

  // ======================================================
  // FORMAT DATE
  // ======================================================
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

  // ======================================================
  // ABSENT LOGIC (used for counts)
  // ======================================================
  const isAbsentForCounts = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase();

    return (
      status === "late" ||
      status === "system_invalidated" ||
      reason === "outside_timeout" ||
      reason === "late" ||
      reason === "connection_lost" ||
      status === "absent"
    );
  };

  // ======================================================
  // STATUS LABEL
  // ======================================================
  const getStatusLabel = (log) => {
    const status = (log.status || "").toLowerCase();
    return status === "validated" ? "Validated" : "Invalidated";
  };

  // ======================================================
  // REASON LABEL — FINAL VERSION (MATCHES DASHBOARD.JS)
  // ======================================================
  const getReasonLabel = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase().trim();

    if (status === "validated") return "Inside Event";

    if (reason === "late") return "Late (ABSENT)";
    if (reason === "outside_venue") return "Outside Event";
    if (reason === "outside_timeout") return "Away for too long (ABSENT)";
    if (reason === "connection_lost_temp") return "Connection Lost";
    if (reason === "connection_lost") return "Connection Lost (ABSENT)";

    if (status === "late") return "Late (ABSENT)";
    if (status === "system_invalidated") return "Connection Lost (ABSENT)";

    if (isAbsentForCounts(log)) return "Absent";

    return "—";
  };

  // ======================================================
  // FILTERING
  // ======================================================
  useEffect(() => {
    let results = logs;
    const term = search.toLowerCase();

    if (term) {
      results = results.filter(
        (l) =>
          (l.studentID || "—").toLowerCase().includes(term) ||
          (l.studentName || "—").toLowerCase().includes(term) ||
          (l.email || "—").toLowerCase().includes(term)
      );
    }

    if (statusFilter === "Validated") {
      results = results.filter(
        (l) => (l.status || "").toLowerCase() === "validated"
      );
    } else if (statusFilter === "Invalidated") {
      results = results.filter(
        (l) => (l.status || "").toLowerCase() !== "validated"
      );
    }

    setFiltered(results);
  }, [logs, search, statusFilter]);

  // ======================================================
  // SUMMARY COUNTS
  // ======================================================
  const counts = useMemo(() => {
    const validated = logs.filter(
      (l) => (l.status || "").toLowerCase() === "validated"
    ).length;

    return {
      total: logs.length,
      validated,
      invalid: logs.length - validated,
    };
  }, [logs]);

  // ======================================================
  // CSV EXPORT
  // ======================================================
  const downloadCSV = () => {
    if (filtered.length === 0) return;

    const headers =
      selectedEvent === "All"
        ? [
            "Event",
            "Student ID",
            "Student Name",
            "Email",
            "Date",
            "Status",
            "Status Reason",
          ]
        : [
            "Student ID",
            "Student Name",
            "Email",
            "Date",
            "Status",
            "Status Reason",
          ];

    const rows = filtered.map((log) => {
      const eventTitle =
        events.find((e) => e.id === log.eventId)?.title || "—";

      const dataRow = [
        log.studentID,
        log.studentName,
        log.email || "—",
        fmtDate(log.timestamp),
        getStatusLabel(log),
        getReasonLabel(log),
      ];

      return selectedEvent === "All" ? [eventTitle, ...dataRow] : dataRow;
    });

    const csv =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

    const filename = `AttendanceReport_${new Date()
      .toISOString()
      .split("T")[0]}.csv`;

    const link = document.createElement("a");
    link.href = encodeURI(csv);
    link.download = filename;
    link.click();
  };

  // ======================================================
  // EVENT DROPDOWN
  // ======================================================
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

  // ======================================================
  // UI
  // ======================================================
  if (!ready) {
    return (
      <div className="flex h-screen items-center justify-center text-gray-600">
        Loading attendance logs...
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-gray-100 font-poppins">
      <Sidebar />

      <div className="flex-1 p-10 overflow-y-auto">
        {/* HEADER */}
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-3xl font-semibold text-gray-800">
            Attendance Logs
          </h1>

          <div className="text-right text-sm text-gray-600">
            <div>Total: {counts.total}</div>
            <div className="text-green-600">
              Validated: {counts.validated}
            </div>
            <div className="text-red-600">
              Invalidated / Absent: {counts.invalid}
            </div>
          </div>
        </div>

        {/* FILTERS */}
        <div className="flex flex-col md:flex-row gap-4 mb-6">
          <select
            value={selectedEvent}
            onChange={(e) => setSelectedEvent(e.target.value)}
            className="px-4 py-3 rounded-lg border bg-white shadow-sm"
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
            placeholder="Search Student ID, Name, Email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 px-4 py-3 rounded-lg border shadow-sm"
          />

          <button
            onClick={downloadCSV}
            className="px-5 py-3 bg-yellow-400 hover:bg-yellow-500 text-white rounded-lg shadow font-semibold"
          >
            ⬇ Download CSV
          </button>
        </div>

        {/* STATUS FILTER */}
        <div className="flex space-x-3 mb-6">
          {["All", "Validated", "Invalidated"].map((t) => (
            <button
              key={t}
              onClick={() => setStatusFilter(t)}
              className={`px-5 py-2 rounded-lg font-medium border ${
                statusFilter === t
                  ? "bg-yellow-400 text-white border-yellow-400"
                  : "bg-white text-gray-700 border-gray-300 hover:bg-gray-100"
              }`}
            >
              {t}
            </button>
          ))}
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
                <th className="px-6 py-3 text-left">Date</th>
                <th className="px-6 py-3 text-left">Status</th>
                <th className="px-6 py-3 text-left">Status Reason</th>
              </tr>
            </thead>

            <tbody>
              {filtered.length > 0 ? (
                filtered.map((log) => {
                  const isValid =
                    (log.status || "").toLowerCase() === "validated";

                  return (
                    <tr key={log.id} className="border-t hover:bg-gray-50">
                      {selectedEvent === "All" && (
                        <td className="px-6 py-3">
                          {events.find((e) => e.id === log.eventId)?.title ||
                            "—"}
                        </td>
                      )}

                      <td className="px-6 py-3">{log.studentID}</td>
                      <td className="px-6 py-3">{log.studentName}</td>
                      <td className="px-6 py-3">{log.email || "—"}</td>
                      <td className="px-6 py-3">{fmtDate(log.timestamp)}</td>

                      <td className="px-6 py-3">
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-semibold ${
                            isValid
                              ? "bg-green-100 text-green-700"
                              : "bg-red-100 text-red-700"
                          }`}
                        >
                          {getStatusLabel(log)}
                        </span>
                      </td>

                      <td className="px-6 py-3">{getReasonLabel(log)}</td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td
                    colSpan={selectedEvent === "All" ? 7 : 6}
                    className="px-6 py-10 text-center text-gray-500 italic"
                  >
                    No attendance logs found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-gray-400 mt-4">
          * The system matches Dashboard.js perfectly — statuses like Late,
          Outside Event, Away Too Long, and Connection Lost are shown under
          Status Reason.
        </p>
      </div>
    </div>
  );
}
