// src/pages/Dashboard.js
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import { db } from "../firebase/firebaseConfig";
import {
  collection,
  getCountFromServer,
  query,
  where,
  onSnapshot,
  limit,
  orderBy,
  updateDoc,
  doc,
} from "firebase/firestore";
import Swal from "sweetalert2";

export default function Dashboard() {
  const navigate = useNavigate();

  const [stats, setStats] = useState({
    feedbacks: 0,
    attendanceTotal: 0,
    validated: 0,
    invalidated: 0,
  });

  const [currentEvent, setCurrentEvent] = useState(null);

  const [feedbackToggling, setFeedbackToggling] = useState(false);
  const [eventToggling, setEventToggling] = useState(false);

  const isPresentStatus = (log) => {
    const status = (log.status || "").toLowerCase();
    return status === "validated";
  };

  const isAbsentStatus = (log) => {
    const status = (log.status || "").toLowerCase();
    const reason = (log.reason || "").toLowerCase();

    if (status === "validated") return false;

    if (status === "late" || reason === "late") return true;

    if (reason === "outside_timeout") return true;

    if (status === "system_invalidated") return true;

    if (status === "absent") return true;
    if (!status && reason === "no_record") return true;

    if (status === "invalidated" && reason === "outside_venue") {
      return false;
    }

    if (status === "invalidated" && reason === "connection_lost_temp") {
      return false;
    }

    if (status === "invalidated" && !reason) {
      return true;
    }

    return false;
  };

  useEffect(() => {
    const qRef = query(
      collection(db, "events"),
      where("isCurrent", "==", true),
      limit(1)
    );

    const unsub = onSnapshot(qRef, (snap) => {
      if (snap.empty) {
        setCurrentEvent(null);
      } else {
        const d = snap.docs[0];
        setCurrentEvent({ id: d.id, ...d.data() });
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    if (!currentEvent?.id) {
      setStats((prev) => ({
        ...prev,
        feedbacks: 0,
        attendanceTotal: 0,
        validated: 0,
        invalidated: 0,
      }));
      return;
    }

    const eventId = currentEvent.id;

    (async () => {
      try {
        const feedbackSnap = await getCountFromServer(
          query(collection(db, "feedbacks"), where("eventId", "==", eventId))
        );

        setStats((prev) => ({
          ...prev,
          feedbacks: feedbackSnap.data().count,
        }));
      } catch (err) {
        console.error("Error loading feedback count:", err);
      }
    })();

    const logsQuery = query(
      collection(db, "attendanceLogs"),
      orderBy("timestamp", "desc")
    );

    const unsubLogs = onSnapshot(logsQuery, (snap) => {
      const latestPerUser = new Map();

      snap.docs.forEach((docSnap) => {
        const data = docSnap.data();
        const logEventId = data.eventId || "none";

        if (logEventId !== eventId) return;

        const userKey = data.userId || data.studentID || "anonymous";
        const key = `${logEventId}_${userKey}`;

        if (!latestPerUser.has(key)) {
          latestPerUser.set(key, { id: docSnap.id, ...data });
        }
      });

      const latestArray = Array.from(latestPerUser.values());

      const presentCount = latestArray.filter((d) => isPresentStatus(d)).length;
      const absentCount = latestArray.filter((d) => isAbsentStatus(d)).length;

      const rawLogsForEvent = [];

      snap.docs.forEach((docSnap) => {
        const data = docSnap.data();
        const logEventId = data.eventId || "none";
        if (logEventId !== eventId) return;

        rawLogsForEvent.push({ id: docSnap.id, ...data });
      });

      const sorted = rawLogsForEvent.slice().sort((a, b) => {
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

      const seen = new Set();
      const unique = [];

      for (const log of sorted) {
        let dateKey = "no_date";
        if (log.timestamp) {
          const dateObj = log.timestamp?.seconds
            ? new Date(log.timestamp.seconds * 1000)
            : log.timestamp instanceof Date
            ? log.timestamp
            : new Date(log.timestamp);
          if (!isNaN(dateObj.getTime())) {
            dateKey = dateObj.toISOString().split("T")[0];
          }
        }

        const userKey = log.userId || log.studentID || "no_user";
        const eventKey = log.eventId || "no_event";

        const statusRaw = (log.status || "").toLowerCase();
        const statusGroup =
          statusRaw === "validated" ? "validated" : "invalidated";

        const key = `${userKey}_${eventKey}_${dateKey}_${statusGroup}`;

        if (!seen.has(key)) {
          seen.add(key);
          unique.push(log);
        }
      }

      const totalRows = unique.length;

      setStats((prev) => ({
        ...prev,
        attendanceTotal: totalRows,
        validated: presentCount,
        invalidated: absentCount,
      }));
    });

    return () => {
      unsubLogs();
    };
  }, [currentEvent?.id]);

  const handleToggleFeedback = async () => {
    if (!currentEvent?.id) return;
    const next = !Boolean(currentEvent.feedbackOpen);
    setFeedbackToggling(true);

    try {
      await updateDoc(doc(db, "events", currentEvent.id), {
        feedbackOpen: next,
      });

      Swal.fire({
        icon: "success",
        title: next ? "Feedback Form Opened" : "Feedback Form Closed",
        timer: 1400,
        showConfirmButton: false,
        position: "top-end",
        toast: true,
      });
    } catch (e) {
      Swal.fire({
        icon: "error",
        title: "Failed to update",
        text: e?.message || "",
      });
    } finally {
      setFeedbackToggling(false);
    }
  };

  const handleToggleEventOpen = async () => {
    if (!currentEvent?.id) return;
    const next = !Boolean(currentEvent.attendanceOpen);
    setEventToggling(true);

    try {
      await updateDoc(doc(db, "events", currentEvent.id), {
        attendanceOpen: next,
      });

      Swal.fire({
        icon: "success",
        title: next ? "Event Opened" : "Event Closed",
        text: next
          ? "Mobile app will now auto-validate attendance for this event."
          : "Mobile app will stop auto-validating attendance.",
        timer: 1800,
        showConfirmButton: false,
        position: "top-end",
        toast: true,
      });
    } catch (e) {
      Swal.fire({
        icon: "error",
        title: "Failed to update event status",
        text: e?.message || "",
      });
    } finally {
      setEventToggling(false);
    }
  };

  const handleResetEvent = async () => {
    if (!currentEvent?.id) return;

    try {
      await updateDoc(doc(db, "events", currentEvent.id), {
        attendanceOpen: false,
      });

      setTimeout(async () => {
        await updateDoc(doc(db, "events", currentEvent.id), {
          attendanceOpen: true,
        });
      }, 1500);

      Swal.fire({
        icon: "success",
        title: "Event Reset",
        text: "Attendance closed for 1.5s then reopened.",
        timer: 1400,
        showConfirmButton: false,
        position: "top-end",
        toast: true,
      });
    } catch (e) {
      Swal.fire({
        icon: "error",
        title: "Failed to reset event",
        text: e?.message || "",
      });
    }
  };

  return (
    <div className="flex h-screen bg-gray-100 font-poppins">
      <Sidebar />

      <div className="flex-1 p-10 overflow-y-auto">
        <h1 className="text-3xl font-semibold mb-10 text-gray-800">
          Welcome back, <span className="text-yellow-500">Admin!</span>
        </h1>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="bg-white rounded-xl shadow-md p-6 transition hover:shadow-lg md:col-span-1">
            <h2 className="text-lg font-semibold text-gray-800 mb-2">
              Current Event
            </h2>

            {currentEvent ? (
              <>
                <p className="text-xl font-bold text-yellow-500">
                  {currentEvent.title}
                </p>
                <p className="text-sm text-gray-500 mt-1">
                  @ {currentEvent.location}
                </p>
                <p className="text-xs text-gray-400 mt-1">
                  {currentEvent.date}
                </p>

                <div className="mt-5 space-y-6">
                  <div>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-gray-700">
                          Open Event (Attendance)
                        </p>
                        <p className="text-xs text-gray-500">
                          When ON, mobile app auto-validates attendance.
                        </p>
                      </div>

                      <button
                        onClick={handleToggleEventOpen}
                        disabled={eventToggling}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${
                          currentEvent.attendanceOpen
                            ? "bg-yellow-500"
                            : "bg-gray-300"
                        } ${
                          eventToggling
                            ? "opacity-70 cursor-not-allowed"
                            : "hover:brightness-95"
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                            currentEvent.attendanceOpen
                              ? "translate-x-5"
                              : "translate-x-1"
                          }`}
                        />
                      </button>
                    </div>

                    <div className="mt-3">
                      <span
                        className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold ${
                          currentEvent.attendanceOpen
                            ? "bg-green-100 text-green-700"
                            : "bg-gray-100 text-gray-700"
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            currentEvent.attendanceOpen
                              ? "bg-green-500"
                              : "bg-gray-400"
                          }`}
                        />
                        {currentEvent.attendanceOpen
                          ? "EVENT OPEN"
                          : "EVENT CLOSED"}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-gray-700">
                          Feedback Form
                        </p>
                        <p className="text-xs text-gray-500">
                          Toggle the mobile feedback form.
                        </p>
                      </div>

                      <button
                        onClick={handleToggleFeedback}
                        disabled={feedbackToggling}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${
                          currentEvent.feedbackOpen
                            ? "bg-yellow-500"
                            : "bg-gray-300"
                        } ${
                          feedbackToggling
                            ? "opacity-70 cursor-not-allowed"
                            : "hover:brightness-95"
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                            currentEvent.feedbackOpen
                              ? "translate-x-5"
                              : "translate-x-1"
                          }`}
                        />
                      </button>
                    </div>

                    <div className="mt-3">
                      <span
                        className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold ${
                          currentEvent.feedbackOpen
                            ? "bg-yellow-100 text-yellow-700"
                            : "bg-gray-100 text-gray-700"
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            currentEvent.feedbackOpen
                              ? "bg-yellow-500"
                              : "bg-gray-400"
                          }`}
                        />
                        {currentEvent.feedbackOpen
                          ? "FEEDBACK OPEN"
                          : "FEEDBACK CLOSED"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 text-right">
                  <button
                    onClick={handleResetEvent}
                    className="text-xs text-gray-300 opacity-30 hover:opacity-100 transition"
                    title="Cheat: Reset Event (closes for 1.5s then reopens)"
                  >
                    🔄
                  </button>
                </div>
              </>
            ) : (
              <p className="text-gray-500">
                No current event. Set one in{" "}
                <span className="font-semibold">Manage Events</span>.
              </p>
            )}
          </div>

          <div className="bg-white rounded-xl shadow-md p-6 transition hover:shadow-lg">
            <h2 className="text-lg font-semibold text-gray-800 mb-2">
              Total Feedback
            </h2>
            <p className="text-4xl font-bold text-yellow-500">
              {stats.feedbacks}
            </p>
          </div>

          <div className="bg-white rounded-xl shadow-md p-6 transition hover:shadow-lg flex flex-col justify-between">
            <div>
              <h2 className="text-lg font-semibold text-gray-800 mb-2">
                Notifications
              </h2>
              <p className="text-sm text-gray-500">
                Send updates or announcements.
              </p>
            </div>
            <button
              className="mt-4 bg-gray-700 hover:bg-gray-600 text-white font-medium py-2 rounded-md shadow-md transition"
              onClick={() => navigate("/admin/notifications")}
            >
              Add Notifications
            </button>
          </div>

          <div className="bg-white rounded-xl shadow-md p-6 transition hover:shadow-lg flex flex-col justify-between">
            <div>
              <h2 className="text-lg font-semibold text-gray-800 mb-2">
                Present Students
              </h2>
            </div>
            <button
              onClick={() => navigate("/admin/validated")}
              className="mt-4 bg-gray-700 hover:bg-gray-600 text-white font-medium py-2 rounded-md shadow-md transition"
            >
              View Present Students
            </button>
          </div>

          <div className="bg-white rounded-xl shadow-md p-6 transition hover:shadow-lg flex flex-col justify-between">
            <div>
              <h2 className="text-lg font-semibold text-gray-800 mb-2">
                Absent Students
              </h2>
              
            </div>
            <button
              onClick={() => navigate("/admin/invalidated")}
              className="mt-4 bg-gray-700 hover:bg-gray-600 text-white font-medium py-2 rounded-md shadow-md transition"
            >
              View Absent Students
            </button>
          </div>

          <div className="bg-white rounded-xl shadow-md p-6 transition hover:shadow-lg flex flex-col justify-between">
            <div>
              <h2 className="text-lg font-semibold text-gray-800 mb-2">
                Logs
              </h2>
            
            </div>
            <button
              onClick={() => navigate("/admin/attendance-logs")}
              className="mt-4 bg-gray-700 hover:bg-gray-600 text-white font-medium py-2 rounded-md shadow-md transition"
            >
              View Logs
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
