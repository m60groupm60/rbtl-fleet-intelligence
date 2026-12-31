"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import WorkingHours from "./WorkingHours";
import FleetManagement from "./FleetManagement";
import Rota from "./Rota";
import DriverStatus from "./DriverStatus";
import Scorecard from "./Scorecard";
import WeeklyOverview from "./WeeklyOverview";
import ClearQuoteWeekly from "./ClearQuoteWeekly";
import Collections from "./Collections";
import CapacityPlanning from "./CapacityPlanning";
import DailyOperations from "./DailyOperations";
import AlertSettings from "./AlertSettings";
import Availability from "./Availability";
import { browserClient } from "@/lib/supabase";
import type { ChangeEvent, ReactNode } from "react";

type Profile = {
  id: string;
  full_name: string | null;
  role: string;
};

type Row = Record<string, unknown>;

const text = (value: unknown): string =>
  value == null ? "" : String(value);

const regKey = (value: unknown): string =>
  text(value).toUpperCase().replace(/[^A-Z0-9]/g, "");

const today = (): string => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const part = (type: string) =>
    parts.find((p) => p.type === type)?.value || "";

  return `${part("year")}-${part("month")}-${part("day")}`;
};

export default function Dashboard({
  profile,
}: {
  profile: Profile;
}) {
  const db = useMemo(() => browserClient(), []);
  const manager = profile.role === "manager";

  const [tab, setTab] = useState("overview");
  const [menuCollapsed, setMenuCollapsed] = useState(false);
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const [alertSel, setAlertSel] = useState("");
  const [alertOpen, setAlertOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try { setMenuCollapsed(localStorage.getItem("rbtl-menu-collapsed") === "true"); } catch {}
  }, []);
  function toggleMenu() {
    const next = !menuCollapsed;
    setMenuCollapsed(next);
    try { localStorage.setItem("rbtl-menu-collapsed", String(next)); } catch {}
  }
  const [cqDate, setCqDate] = useState(today());
  const [cqRows, setCqRows] = useState<Row[]>([]);
  const [cqError, setCqError] = useState("");
  const [cqLoading, setCqLoading] = useState(true);
  const [cqOutstanding, setCqOutstanding] = useState(false);
  const [cqView, setCqView] = useState<"daily" | "weekly">("daily");
  const [cqRefresh, setCqRefresh] = useState(0);
  const [cqLoadedDate, setCqLoadedDate] = useState("");
  const [overviewOutstanding, setOverviewOutstanding] = useState(false);

  useEffect(() => {
    if (!manager || (tab !== "clearquote" && tab !== "overview")) return;
    const controller = new AbortController();
    async function fetchChecks() {
      setCqLoading(true);
      setCqError("");
      setCqLoadedDate("");
      try {
        const response = await fetch(`/api/clearquote?date=${encodeURIComponent(cqDate)}`, {
          cache: "no-store", signal: controller.signal,
        });
        const json = await response.json();
        if (!response.ok || !json.success || !Array.isArray(json.inspections)) {
          throw new Error(json.error || "Unable to load ClearQuote inspections");
        }
        if (!controller.signal.aborted) {
          setCqRows(json.inspections);
          setCqLoadedDate(cqDate);
        }
      } catch (err) {
        if (!controller.signal.aborted) setCqError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!controller.signal.aborted) setCqLoading(false);
      }
    }
    void fetchChecks();
    const timer = window.setInterval(fetchChecks, 15 * 60 * 1000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [manager, tab, cqDate, cqRefresh]);
  const [dailyDate, setDailyDate] = useState(today());
  const [hiddenAlertTypes, setHiddenAlertTypes] = useState<string[]>([]);
  const [hideZeroAlertDrivers, setHideZeroAlertDrivers] = useState(false);
  const [showDailyFilters, setShowDailyFilters] = useState(false);
  const [dailySort, setDailySort] = useState("registration");
  const [dailySortDesc, setDailySortDesc] = useState(false);
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [vehicle, setVehicle] = useState("");
  const [driver, setDriver] = useState("");
  const [alertType, setAlertType] = useState("");
  const [result, setResult] = useState("");

  const [vehicles, setVehicles] = useState<Row[]>([]);
  const [assignments, setAssignments] = useState<Row[]>([]);
  const [inspections, setInspections] = useState<Row[]>([]);
  const [alerts, setAlerts] = useState<Row[]>([]);
  const [profiles, setProfiles] = useState<Row[]>([]);
  const [manualOverrides, setOverrides] = useState<Row[]>([]);
  const [idRows, setIdRows] = useState<Row[]>([]);
  const [roster, setRoster] = useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const [savingKey, setSavingKey] = useState("");
  const [saveMessage, setSaveMessage] = useState("");

  async function load() {
    setLoading(true);
    setError("");

    try {
      const requests = await Promise.all([
        db.from("vehicles")
          .select("*")
          .order("registration")
          .limit(1000),

        db.from("driver_assignments")
          .select("*")
          .gte("assignment_date", from)
          .lte("assignment_date", to)
          .limit(5000),

        db.from("dvic_inspections")
          .select("*")
          .gte("inspection_date", from)
          .lte("inspection_date", to)
          .limit(5000),

        db.from("netradyne_alerts")
          .select("*")
          .gte("alert_date", from)
          .lte("alert_date", to)
          .limit(5000),

        manager
          ? db.from("profiles")
              .select("id,full_name,role")
              .limit(1000)
          : Promise.resolve({ data: [], error: null }),

        manager
          ? db.from("netradyne_driver_overrides")
              .select("*")
              .gte("assignment_date", from)
              .lte("assignment_date", to)
              .limit(5000)
          : Promise.resolve({ data: [], error: null }),

        manager
          ? db.from("driver_assignments")
              .select("driver_name,inspector_id")
              .not("driver_name", "is", null)
              .order("assignment_date", { ascending: false })
              .limit(5000)
          : Promise.resolve({ data: [], error: null }),

        manager
          ? db.from("ops_drivers")
              .select("driver_name")
              .eq("active", true)
              .limit(1000)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const tables = [
        "vehicles",
        "driver_assignments",
        "dvic_inspections",
        "netradyne_alerts",
        "profiles",
        "netradyne_driver_overrides",
        "driver_roster",
        "ops_drivers",
      ];

      const failures = requests
        .map((response, index) =>
          response.error
            ? `${tables[index]}: ${response.error.message}`
            : null
        )
        .filter(Boolean);

      if (failures.length) {
        setError(failures.join(" | "));
      }

      setVehicles(requests[0].data || []);
      setAssignments(requests[1].data || []);
      setInspections(requests[2].data || []);
      setAlerts(requests[3].data || []);
      setProfiles(requests[4].data || []);
      setOverrides(requests[5].data || []);
      setIdRows(requests[6].data || []);

      setRoster(
        [
          ...new Set(
            [...(requests[6].data || []), ...(requests[7].data || [])]
              .map((row) => text(row.driver_name).trim())
              .filter(
                (name) =>
                  name &&
                  name.toUpperCase() !== "UNMAPPED"
              )
          ),
        ].sort()
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load data"
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [from, to]);

  useEffect(() => {
    if (!manager || tab !== "overview") return;
    const timer = window.setInterval(() => { void load(); }, 15 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [manager, tab, from, to]);

  const profileNames = useMemo(
    () =>
      new Map(
        profiles.map((p) => [
          text(p.id),
          text(p.full_name) || "Unnamed driver",
        ])
      ),
    [profiles]
  );

  const assignmentName = (row: Row): string => {
    const direct = text(row.driver_name).trim();

    if (direct && direct.toUpperCase() !== "UNMAPPED") {
      return direct;
    }

    return (
      profileNames.get(text(row.driver_id)) ||
      "Unmapped"
    );
  };

  // Who really drove a van: the person who did its DVIC pre-trip check, when their Amazon
  // inspector ID is known from past assignments and differs from the assigned driver.
  // A manual change (netradyne_driver_overrides) always wins.
  const inspectorNames = useMemo(() => {
    const counts = new Map<string, Map<string, number>>();
    idRows.forEach((r) => {
      const id = text(r.inspector_id).trim();
      const name = text(r.driver_name).trim();
      if (!id || !name || /^(unmapped|unassigned|unknown)$/i.test(name)) return;
      const m = counts.get(id) || new Map<string, number>();
      m.set(name, (m.get(name) || 0) + 1);
      counts.set(id, m);
    });
    const out = new Map<string, string>();
    counts.forEach((m, id) => {
      out.set(id, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]);
    });
    return out;
  }, [idRows]);

  // When a van has several checks the latest one wins (an earlier check can be a device still signed in as someone else).
  const checkTime = (i: Row): number => {
    const a = Date.parse(text(i.source_timestamp));
    if (!Number.isNaN(a)) return a;
    const b = Date.parse(`${text(i.inspection_date)}T${text(i.inspection_time).slice(0, 8)}`);
    if (!Number.isNaN(b)) return b;
    const c = Date.parse(text(i.created_at));
    return Number.isNaN(c) ? 0 : c;
  };

  const latestCheckByVan = useMemo(() => {
    const out = new Map<string, Row>();
    inspections.forEach((i) => {
      const id = text(i.inspector_id).trim();
      const reg = regKey(i.registration);
      const date = text(i.inspection_date);
      if (!id || !reg || !date) return;
      const key = `${date}|${reg}`;
      const prev = out.get(key);
      if (!prev || checkTime(i) >= checkTime(prev)) out.set(key, i);
    });
    return out;
  }, [inspections]);

  const autoOverrides = useMemo(() => {
    const manualKeys = new Set(
      manualOverrides.map((o) => `${text(o.assignment_date)}|${regKey(o.registration)}`)
    );
    const out: Row[] = [];
    latestCheckByVan.forEach((check, key) => {
      if (manualKeys.has(key)) return;
      const name = inspectorNames.get(text(check.inspector_id).trim());
      if (!name) return;
      const [date, reg] = key.split("|");
      const assigned = [
        ...new Set(
          assignments
            .filter((a) => text(a.assignment_date) === date && regKey(a.registration) === reg)
            .map(assignmentName)
            .filter((n) => n !== "Unmapped")
        ),
      ];
      if (assigned.length === 1 && assigned[0] === name) return;
      out.push({ assignment_date: date, registration: reg, driver_name: name, auto: true, was: assigned.join(", ") || "—" });
    });
    return out.sort((a, b) => text(b.assignment_date).localeCompare(text(a.assignment_date)));
  }, [latestCheckByVan, assignments, manualOverrides, inspectorNames, profiles]);

  const overrides = useMemo(() => [...manualOverrides, ...autoOverrides], [manualOverrides, autoOverrides]);

  // DVIC checks done by an inspector ID we cannot match to a driver: let a manager pick who drove the van.
  const unknownChecks = useMemo(() => {
    const manualKeys = new Set(
      manualOverrides.map((o) => `${text(o.assignment_date)}|${regKey(o.registration)}`)
    );
    const out: Row[] = [];
    latestCheckByVan.forEach((check, key) => {
      if (manualKeys.has(key)) return;
      const id = text(check.inspector_id).trim();
      if (inspectorNames.has(id)) return; // known driver - handled automatically
      const [date, reg] = key.split("|");
      const rows = assignments.filter(
        (a) => text(a.assignment_date) === date && regKey(a.registration) === reg
      );
      if (rows.some((a) => text(a.inspector_id).trim() === id)) return; // it is the assigned driver's own ID
      const assigned = rows.map(assignmentName).filter((n) => n !== "Unmapped");
      out.push({ assignment_date: date, registration: reg, inspector_id: id, was: assigned.join(", ") || "—" });
    });
    return out.sort((a, b) => text(b.assignment_date).localeCompare(text(a.assignment_date)));
  }, [latestCheckByVan, assignments, manualOverrides, inspectorNames, profiles]);

  const overrideName = (
    registration: string,
    date: string
  ): string =>
    text(
      overrides.find(
        (o) =>
          regKey(o.registration) === regKey(registration) &&
          text(o.assignment_date) === date
      )?.driver_name
    ).trim();

  const driverNames = (
    registration: string,
    date?: string
  ): string => {
    const names = assignments
      .filter(
        (a) =>
          regKey(a.registration) === regKey(registration) &&
          (!date || text(a.assignment_date) === date)
      )
      .map(assignmentName)
      .filter((name) => name !== "Unmapped");

    return [...new Set(names)].join(", ") || "—";
  };

  const alertDriverName = (row: Row): string =>
    overrideName(
      text(row.registration),
      text(row.alert_date)
    ) ||
    driverNames(
      text(row.registration),
      text(row.alert_date)
    );

  const driverOptions = [
    ...new Set(
      [
        ...roster,
        ...assignments.map(assignmentName),
        ...overrides.map((o) => text(o.driver_name)),
      ].filter(
        (name) =>
          name &&
          name !== "Unmapped" &&
          name !== "—"
      )
    ),
  ].sort();

  const matchesDriver = (row: Row): boolean =>
    !driver ||
    text(row.driver_id) === driver ||
    assignmentName(row) === driver ||
    text(row.inspector_id) === driver;

  const matchingAssignments = (
    registration: string,
    date: string
  ): Row[] =>
    assignments.filter(
      (a) =>
        regKey(a.registration) === regKey(registration) &&
        text(a.assignment_date) === date
    );

  const assignmentByInspectionId = useMemo(
    () =>
      new Map(
        assignments
          .filter((a) => text(a.inspection_id))
          .map((a) => [text(a.inspection_id), a])
      ),
    [assignments]
  );

  const inspectionDriver = (row: Row): string => {
    const match = assignmentByInspectionId.get(
      text(row.inspection_id)
    );

    return match
      ? assignmentName(match)
      : driverNames(
          text(row.registration),
          text(row.inspection_date)
        );
  };

  const matchesRelatedDriver = (
    row: Row,
    dateField: string
  ): boolean => {
    if (!driver) return true;

    if (text(row.driver_id) === driver) return true;

    const match = assignmentByInspectionId.get(
      text(row.inspection_id)
    );

    if (match) return matchesDriver(match);

    return matchingAssignments(
      text(row.registration),
      text(row[dateField])
    ).some(matchesDriver);
  };

  const registrations = useMemo(
    () =>
      [
        ...new Set(
          [
            ...vehicles,
            ...assignments,
            ...inspections,
            ...alerts,
          ]
            .map((row) => regKey(row.registration))
            .filter(Boolean)
        ),
      ].sort(),
    [vehicles, assignments, inspections, alerts]
  );

  const alertTypes = [
    ...new Set(
      alerts.map((a) => text(a.alert_type)).filter(Boolean)
    ),
  ].sort();

  const filteredAssignments = assignments.filter(
    (a) =>
      (!vehicle ||
        regKey(a.registration) === regKey(vehicle)) &&
      matchesDriver(a)
  );

  const filteredInspections = inspections.filter(
    (i) =>
      (!vehicle ||
        regKey(i.registration) === regKey(vehicle)) &&
      matchesRelatedDriver(i, "inspection_date") &&
      (!result || text(i.result) === result)
  );

  const filteredAlerts = alerts.filter((a) => {
    if (
      vehicle &&
      regKey(a.registration) !== regKey(vehicle)
    ) {
      return false;
    }

    if (tab !== "overview" && alertType && text(a.alert_type) !== alertType) {
      return false;
    }

    if (!driver) return true;

    const manual = overrideName(
      text(a.registration),
      text(a.alert_date)
    );

    if (manual) return manual === driver;

    return matchesRelatedDriver(a, "alert_date");
  });

  const alertCount = filteredAlerts.reduce(
    (sum, a) => sum + (Number(a.event_count) || 0),
    0
  );

  // Vans with Netradyne activity in the selected range.
  const vanCount = new Set(
    filteredAlerts.map((a) => regKey(a.registration)).filter(Boolean)
  ).size;

  // Vans assigned to a driver during the selected range.
  const activeVehicleCount = new Set(
    filteredAssignments.map((a) => regKey(a.registration)).filter(Boolean)
  ).size;

  // Count real DVIC records once, using the unique inspection ID.
  // Rows without an inspection ID use their database row ID.
  const inspectionKey = (i: Row): string =>
    text(i.inspection_id).trim() || `row-${text(i.id)}`;

  const uniqueInspections = [
    ...new Map(
      filteredInspections.map((i) => [inspectionKey(i), i] as const)
    ).values(),
  ];

  const dvicCount = uniqueInspections.length;

  const unassignedAlerts = manager
    ? [
        ...new Map(
          alerts
            .filter(
              (a) =>
                !overrideName(
                  text(a.registration),
                  text(a.alert_date)
                ) &&
                driverNames(
                  text(a.registration),
                  text(a.alert_date)
                ) === "—"
            )
            .map((a) => [
              `${text(a.alert_date)}|${regKey(a.registration)}`,
              {
                date: text(a.alert_date),
                registration: regKey(a.registration),
              },
            ])
        ).values(),
      ]
        .map((item) => ({
          ...item,
          count: alerts
            .filter(
              (a) =>
                text(a.alert_date) === item.date &&
                regKey(a.registration) === item.registration
            )
            .reduce(
              (sum, a) =>
                sum + (Number(a.event_count) || 0),
              0
            ),
        }))
        .filter((item) => item.count > 0)
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            a.registration.localeCompare(b.registration)
        )
    : [];

  async function saveOverride(
    date: string,
    registration: string,
    driverName: string
  ) {
    if (!manager || !driverName) return;

    const key = `${date}|${registration}`;

    setSavingKey(key);
    setSaveMessage("");

    try {
      const { error: saveError } = await db
        .from("netradyne_driver_overrides")
        .upsert(
          {
            assignment_date: date,
            registration: regKey(registration),
            driver_name: driverName,
            created_by: profile.id,
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: "assignment_date,registration",
          }
        );

      if (saveError) {
        setSaveMessage(`Error: ${saveError.message}`);
        return;
      }

      setSaveMessage(
        `Saved ${registration} for ${date}: ${driverName}`
      );

      await load();
    } catch (err) {
      setSaveMessage(
        err instanceof Error
          ? err.message
          : "Unable to save assignment"
      );
    } finally {
      setSavingKey("");
    }
  }

  const breakdown = registrations
    .filter(
      (reg) => !vehicle || reg === regKey(vehicle)
    )
    .map((registration) => {
      const relatedAssignments =
        filteredAssignments.filter(
          (a) =>
            regKey(a.registration) === registration
        );

      const relatedAlerts = filteredAlerts.filter(
        (a) =>
          regKey(a.registration) === registration
      );

      const names = [
        ...new Set(
          [
            ...relatedAssignments
              .map(assignmentName)
              .filter((name) => name !== "Unmapped"),

            ...relatedAlerts
              .map((a) =>
                overrideName(
                  registration,
                  text(a.alert_date)
                )
              )
              .filter(Boolean),
          ]
        ),
      ];

      return {
        registration,
        driver: names.join(", ") || "—",
        inspections: uniqueInspections.filter(
          (i) => regKey(i.registration) === registration
        ).length,
        alerts: relatedAlerts.reduce(
          (sum, a) =>
            sum + (Number(a.event_count) || 0),
          0
        ),
      };
    })
    .filter(
      (row) =>
        row.inspections > 0 ||
        row.alerts > 0 ||
        row.driver !== "—"
    )
    .sort((a, b) => b.alerts - a.alerts);

  // The daily report uses the same Supabase data and saved van/date overrides
  // as the existing Overview and Netradyne pages.
  const canonicalAlertTypes = [
    "Low Impact", "Driver Initiated", "Potential Collision",
    "Sign Violations", "Traffic Light Violation", "U Turn",
    "Hard Braking", "Hard Turn", "Hard Acceleration",
    "Driver Distraction", "Following Distance", "Speeding Violations",
    "Seatbelt Compliance", "Camera Obstruction", "Collision Warning", "Backing",
  ];
  const normalizeAlertType = (raw: unknown): string => {
    const value = text(raw).trim();
    const key = value.toLowerCase().replace(/[^a-z0-9]/g, "");
    const match = canonicalAlertTypes.find(
      (name) => name.toLowerCase().replace(/[^a-z0-9]/g, "") === key
    );
    return match || value;
  };
  const dailyAlertTypes = [
    ...canonicalAlertTypes,
    ...new Set(alerts.map((a) => normalizeAlertType(a.alert_type)).filter(Boolean)),
  ].filter((type, index, all) => all.indexOf(type) === index);
  const shownDailyTypes = dailyAlertTypes.filter(
    (type) => !hiddenAlertTypes.includes(type)
  );

  type DailyEntry = {
    date: string;
    registration: string;
    driverName: string;
    counts: Record<string, number>;
  };

  const dailyRowsMap = new Map<string, DailyEntry>();
  const getDailyRow = (date: string, registration: string, name: string) => {
    const key = [date, registration, name].join("|");
    let row = dailyRowsMap.get(key);
    if (!row) {
      row = { date, registration, driverName: name, counts: {} };
      dailyRowsMap.set(key, row);
    }
    return row;
  };

  // Include assigned drivers even if they triggered no alerts.
  assignments.forEach((a) => {
    const date = text(a.assignment_date);
    const registration = regKey(a.registration);
    const name = assignmentName(a);
    if (date !== dailyDate || !registration || name === "Unmapped") return;
    if (vehicle && registration !== regKey(vehicle)) return;
    if (driver && name !== driver) return;
    getDailyRow(date, registration, name);
  });

  // An override represents all alerts for the selected van on that date.
  overrides.forEach((o) => {
    const date = text(o.assignment_date);
    const registration = regKey(o.registration);
    const name = text(o.driver_name).trim();
    if (date !== dailyDate || !registration || !name) return;
    if (vehicle && registration !== regKey(vehicle)) return;
    if (driver && name !== driver) return;
    getDailyRow(date, registration, name);
  });

  alerts.forEach((a) => {
    const date = text(a.alert_date);
    const registration = regKey(a.registration);
    const type = normalizeAlertType(a.alert_type);
    if (date !== dailyDate || !registration || !type) return;
    if (vehicle && registration !== regKey(vehicle)) return;

    const manual = overrideName(registration, date);
    const known = [...new Set(
      matchingAssignments(registration, date)
        .map(assignmentName)
        .filter((name) => name && name !== "Unmapped")
    )];

    // If several drivers shared a van, do not guess who caused its alerts.
    const name = manual || (known.length === 1 ? known[0] : "Unassigned");
    if (driver && name !== driver) return;
    const row = getDailyRow(date, registration, name);
    row.counts[type] = (row.counts[type] || 0) + (Number(a.event_count) || 0);
  });

  const dailyAllCount = (row: DailyEntry) =>
    Object.values(row.counts).reduce((sum, count) => sum + count, 0);

  const dailyCount = (row: DailyEntry) =>
    shownDailyTypes.reduce((sum, type) => sum + (row.counts[type] || 0), 0);

  const dailyRows = [...dailyRowsMap.values()]
    .filter((row) => !hideZeroAlertDrivers || dailyCount(row) > 0)
    .sort((a, b) => {
      const value = (row: DailyEntry): string | number => {
        if (dailySort === "date") return row.date;
        if (dailySort === "registration") return row.registration;
        if (dailySort === "driver") return row.driverName;
        if (dailySort === "total") return dailyCount(row);
        if (dailySort === "allTotal") return dailyAllCount(row);
        return row.counts[dailySort] || 0;
      };
      const left = value(a);
      const right = value(b);
      const comparison = typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left).localeCompare(String(right));
      return (dailySortDesc ? -comparison : comparison) ||
        a.registration.localeCompare(b.registration) ||
        a.driverName.localeCompare(b.driverName);
    });

  const dailyTotal = dailyRows.reduce((sum, row) => sum + dailyCount(row), 0);
  const dailyAllTotal = dailyRows.reduce((sum, row) => sum + dailyAllCount(row), 0);
  const dailyColumnTotal = (type: string) =>
    dailyRows.reduce((sum, row) => sum + (row.counts[type] || 0), 0);
  const changeDailySort = (column: string) => {
    if (dailySort === column) setDailySortDesc((previous) => !previous);
    else {
      setDailySort(column);
      setDailySortDesc(column === "total" || dailyAlertTypes.includes(column));
    }
  };

  function exportDailyCsv() {
    const headers = ["Date", "Registration", "Driver", ...shownDailyTypes, "Selected Alerts", "All Alerts"];
    const records = dailyRows.map((row) => [
      row.date, row.registration, row.driverName,
      ...shownDailyTypes.map((type) => String(row.counts[type] || 0)),
      String(dailyCount(row)), String(dailyAllCount(row)),
    ]);
    const csv = [headers, ...records]
      .map((cells) => cells.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `RBTL-Daily-Netradyne-${dailyDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function upload(
    event: ChangeEvent<HTMLInputElement>,
    kind: string
  ) {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setUploadMessage("Uploading…");

    try {
      const form = new FormData();
      form.set("file", file);
      form.set("kind", kind);

      const session = await db.auth.getSession();
      const token = session.data.session?.access_token;

      const response = await fetch("/api/import", {
        method: "POST",
        headers: token
          ? { Authorization: `Bearer ${token}` }
          : {},
        body: form,
      });

      const json = await response.json();

      setUploadMessage(
        json.error
          ? `Error: ${json.error}`
          : `Imported ${json.imported} records; skipped ${json.skipped}.`
      );

      if (response.ok) await load();
    } catch (err) {
      setUploadMessage(String(err));
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  async function signOut() {
    await db.auth.signOut();
    window.location.href = "/login";
  }

  const cqReady = !cqLoading && !cqError && cqLoadedDate === cqDate;
  const cqAssigned = new Set(assignments.filter(a => text(a.assignment_date) === cqDate).map(a => regKey(a.registration)).filter(Boolean));
  const cqChecks = cqReady ? cqRows.filter(r => text(r.inspection_date) === cqDate && text(r.inspection_type).trim().toLowerCase() === "daily check") : [];
  const cqRegistrations = [...new Set([...cqAssigned, ...cqChecks.map(r => regKey(r.registration)).filter(Boolean)])].sort();
  const cqReport = cqRegistrations.map(registration => {
    const checks = cqChecks.filter(r => regKey(r.registration) === registration);
    const completed = checks.filter(r => text(r.status).toUpperCase() === "COMPLETED");
    const latest = [...(completed.length ? completed : checks)].sort((a,b) => text(b.submitted_at || b.inspection_time).localeCompare(text(a.submitted_at || a.inspection_time)))[0];
    return { registration, assigned: cqAssigned.has(registration), completed: completed.length > 0, latest,
      driver: driverNames(registration, cqDate),
      newDamage: checks.some(r => r.new_damage === true), existingDamage: checks.some(r => r.existing_damage === true), checklist: checks.some(r => r.checklist_alert === true) };
  }).filter(r => (!vehicle || r.registration === regKey(vehicle)) && (!driver || matchingAssignments(r.registration, cqDate).some(matchesDriver)));
  const cqRequired = cqReport.filter(r => r.assigned).length;
  const cqDone = cqReport.filter(r => r.assigned && r.completed).length;
  const cqMetricsReady = cqReady && !loading && !error && from === cqDate && to === cqDate;
  const cqLastSync = cqChecks.map(r => text(r.synced_at)).filter(Boolean).sort().pop();

  const opsTab = tab === "rota" || tab === "operations" || tab === "fleet" || tab === "drivers" || tab === "scorecard" || tab === "netradyne-flags" || tab === "alert-settings" || tab === "availability" || tab === "weekly" || tab === "capacity" || tab === "collections";
  const ALERT_TREE: { key: string; label: string; icon: ReactNode; children: string[][] }[] = [
    { key: "netradyne", label: "Netradyne", icon: <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/></>, children: [["n:_switch", "Alerts On / Off", "⚙️"], ["n:Speeding Alert", "Speeding Alert", "🚨"], ["n:Traffic Light Violation", "Traffic Light Violation", "🚦"], ["n:Sign Violation", "Sign Violation", "🛑"], ["n:Driver Distraction", "Driver Distraction", "📱"], ["n:Following Distance", "Following Distance", "🚗🚙"]] },
    { key: "rota", label: "Rota", icon: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></>, children: [["r:message_template", "Request Message", "📅"], ["r:reminder_template", "Reminder Message", "🔔"]] },
    { key: "clearquote", label: "ClearQuote", icon: <><rect x="5" y="5" width="14" height="16" rx="2"/><path d="m9 14 2 2 4-4"/></>, children: [["c:daily", "Daily Check Alert", "📋"], ["c:complete", "All Vans Checked", "✅"]] },
  ];
  const navGroups: { key: string; label?: string; icon?: ReactNode; items: string[][] }[] = ([
    { key: "top", items: [["overview", "Daily Overview"], ...(manager ? [["weekly", "Weekly Overview"]] : [])] },
    { key: "operations", label: "Operations", icon: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></>, items: manager ? [["operations", "Daily"], ["rota", "Rota"], ["capacity", "Capacity Planning"], ["collections", "Collections"]] : [] },
    { key: "performance", label: "Performance", icon: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></>, items: [...(manager ? [["scorecard", "Scorecard"], ["concessions", "Concessions"], ["netradyne-flags", "Netradyne"]] : []), ["daily", "Netradyne Alerts"]] },
    { key: "fleet", label: "Fleet", icon: <><path d="M3 5h12v13H3zM15 9h4l3 4v5h-7"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></>, items: manager ? [["fleet", "Fleet Management"], ["clearquote", "ClearQuote Inspections"]] : [] },
    { key: "driver-management", label: "Driver Management", icon: <><circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M17 13a5 5 0 0 1 4 5v3"/></>, items: manager ? [["drivers", "Driver Status"], ["working-hours", "Working Hours"]] : [["assignments", "Driver Assignments"]] },
    { key: "communications", label: "Communication", icon: <><path d="M21 12a8 8 0 0 1-11.7 7L4 20l1.2-4.3A8 8 0 1 1 21 12z"/></>, items: manager ? [["alert-settings", "Communication Alerts"]] : [] },
    { key: "bottom", items: manager ? [["availability", "Driver Availability"]] : [] },
  ]).filter(g => g.items.length);

  const navIcons: Record<string, ReactNode> = {
    drivers: <><circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M17 13a5 5 0 0 1 4 5v3"/></>,
    roster: <><path d="M9 6h11M9 12h11M9 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/></>,
    scorecard: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></>,
    "netradyne-flags": <><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/></>,
    "working-hours": <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    fleet: <><path d="M3 5h12v13H3zM15 9h4l3 4v5h-7"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></>,
    rota: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 14h2M14 14h2"/></>,
    operations: <><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h8"/></>,
    weekly: <><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M7 14h3M14 14h3"/></>,
    capacity: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></>,
    collections: <><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></>,
    overview: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    clearquote: <><rect x="5" y="5" width="14" height="16" rx="2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-4"/></>,
    daily: <><path d="M3 5h12v13H3zM15 9h4l3 4v5h-7"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></>,
    "alert-settings": <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21a2 2 0 0 0 4 0"/></>,
    availability: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/><path d="m9 16 2 2 4-4"/></>,
    concessions: <><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8v5M12 16h.01"/></>,
    assignments: <><circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M17 13a5 5 0 0 1 4 5v3"/></>,
  };

  const pageTitles: Record<string, string> = {
    drivers: "Driver Status",
    scorecard: "Scorecard",
    "netradyne-flags": "Netradyne",
    fleet: "Fleet Management",
    rota: "Rota",
    weekly: "Weekly Overview",
    capacity: "Capacity Planning",
    collections: "Collections",
    operations: "Daily Operations",
    overview: "Daily Overview",
    vans: "Van event breakdown",
    inspections: "Pre-trip DVIC",
    clearquote: "ClearQuote compliance",
    alerts: "Netradyne alerts",
    daily: "Netradyne Alerts",
    concessions: "Concessions",
    "alert-settings": "Communication Alerts",
    availability: "Driver Availability",
    assignments: "Driver assignments",
    import: "Import data",
  };

  return (
    <div className={"shell" + (menuCollapsed ? " menu-collapsed" : "")}>
      <style>{`
        .shell { transition: grid-template-columns 180ms ease; }
        .shell.menu-collapsed { grid-template-columns: 68px minmax(0, 1fr) !important; }
        .shell.menu-collapsed .sidebar { width: 68px !important; min-width: 0 !important; padding: 10px 6px !important; box-sizing: border-box; }
        .shell.menu-collapsed .nav { padding: 12px 0 !important; width: 100%; display: flex; justify-content: center; }
        .shell.menu-collapsed .side-footer { padding: 8px 0 !important; text-align: center; }
        .shell.menu-collapsed .side-footer button { padding: 8px !important; }
        .shell.menu-collapsed .main { min-width: 0; }
        .nav-section { margin-bottom: 4px; }
        .nav-tree { margin: 2px 0 8px 12px; display: grid; gap: 4px; }
        .nav-sub { width: 100%; display: flex; align-items: center; justify-content: space-between; background: #ffffff0d; border: 0; border-radius: 9px; color: #dbe6f5; font-size: 13px; font-weight: 500; min-height: 38px; white-space: nowrap; padding: 0 12px; text-align: left; }
        .nav-sub:hover { background: #ffffff18; }
        .nav-leaf { width: 100%; display: flex; align-items: center; gap: 10px; background: transparent; border: 0; border-radius: 8px; color: #b6c9dc; font-size: 12px; white-space: nowrap; padding: 8px 12px 8px 14px; text-align: left; margin-top: 2px; }
        .nav-leaf:hover { background: #ffffff10; }
        .nav-leaf.active { background: #ffffff1f; color: #fff; }
        .nav-leaf-icon { width: 22px; text-align: center; }
        .nav-leaf-empty { padding: 8px 14px 8px 46px; font-size: 12px; color: #8ea3bf; }
        .shell:not(.menu-collapsed) .sidebar { width: 270px; }
        @media (max-width: 1100px) { .shell:not(.menu-collapsed) .sidebar { width: 240px; } }
        .sidebar .nav { min-height: 42px; display: flex; align-items: center; padding: 0 14px; font-size: 14px; font-weight: 500; white-space: nowrap; margin-bottom: 4px; }
        .nav-top { border-bottom: 1px solid #ffffff1f; margin-bottom: 8px; padding-bottom: 8px; }
        .nav-group { width: 100%; min-height: 42px; display: flex; align-items: center; justify-content: space-between; background: transparent; border: 0; color: #dbe6f5; font-size: 14px; font-weight: 500; letter-spacing: 0; white-space: nowrap; padding: 0 14px; margin-bottom: 4px; border-radius: 10px; cursor: pointer; text-align: left; }
        .nav-group:hover { color: #fff; background: #ffffff0d; }
        .sidebar .nav-section .nav.nav-item { min-height: 40px; font-size: 13px; padding: 0 14px 0 32px; margin-bottom: 4px; }
        .shell.menu-collapsed .nav-section + .nav-section { border-top: 1px solid #ffffff14; margin-top: 6px; padding-top: 6px; }
        .rbtl-menu-toggle { background: transparent; color: inherit; border: 1px solid #53647b; border-radius: 8px; padding: 7px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
        @media (max-width: 700px) { .shell.menu-collapsed { grid-template-columns: 1fr !important; } .shell.menu-collapsed .sidebar { width: 100% !important; } }
      `}</style>
      <aside className="sidebar">
        <div style={{ display: "flex", alignItems: "center", justifyContent: menuCollapsed ? "center" : "space-between", gap: 8, marginBottom: 28 }}>
          {!menuCollapsed && <div className="brand">RBTL <span>HUB</span></div>}
          <button type="button" className="rbtl-menu-toggle" onClick={toggleMenu} title={menuCollapsed ? "Expand menu" : "Minimise menu"} aria-label={menuCollapsed ? "Expand menu" : "Minimise menu"} aria-expanded={!menuCollapsed}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d={menuCollapsed ? "m13 9 3 3-3 3" : "m16 9-3 3 3 3"}/></svg>
          </button>
        </div>

        

        {navGroups.map(group => {
          const closed = !menuCollapsed && !!group.label && !!closedGroups[group.key];
          return (
            <div key={group.key} className={"nav-section" + (group.key === "top" || group.key === "bottom" ? " nav-top" : "")}>
              {group.label && !menuCollapsed && (
                <button type="button" className="nav-group" aria-expanded={!closed} onClick={() => setClosedGroups(c => ({ ...c, [group.key]: !c[group.key] }))}>
                  <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{group.icon}</svg>
                    {group.label}
                  </span>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={closed ? "m9 6 6 6-6 6" : "m6 9 6 6 6-6"} /></svg>
                </button>
              )}
              {!closed && group.items.map(([id, label]) => (
              <Fragment key={id}>
              {(id !== "alert-settings" || menuCollapsed) && <button
                title={label}
                aria-label={label}
                className={
                  "nav " + (group.label ? "nav-item " : "") + (tab === id ? "active" : "")
                }
                onClick={() => {
                  if (id === "daily") {
                    setDailyDate(from);
                    setTo(from);
                  }
                  if (id === "clearquote" || (manager && id === "overview")) {
                    setCqDate(from || today());
                    setTo(from || today());
                    setFrom(from || today());
                  }
                  setTab(id);
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <svg width={group.label && !menuCollapsed ? 16 : 18} height={group.label && !menuCollapsed ? 16 : 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                    {navIcons[id]}
                  </svg>
                  {!menuCollapsed && label}
                </span>
              </button>}
              {id === "alert-settings" && !menuCollapsed && (
                <div className="nav-tree">
                  {ALERT_TREE.map(g => (
                    <div key={g.key}>
                      <button type="button" className="nav-sub" aria-expanded={!!alertOpen[g.key]} onClick={() => setAlertOpen(o => ({ ...o, [g.key]: !o[g.key] }))}>
                        <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{g.icon}</svg>
                          {g.label}
                        </span>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={alertOpen[g.key] ? "m6 9 6 6 6-6" : "m9 6 6 6-6 6"} /></svg>
                      </button>
                      {alertOpen[g.key] && g.children.map(([cid, clabel, cicon]) => (
                        <button key={cid} type="button" className={"nav-leaf " + (tab === "alert-settings" && alertSel === cid ? "active" : "")} onClick={() => { setAlertSel(cid); setTab("alert-settings"); }}>
                          <span className="nav-leaf-icon">{cicon || "○"}</span>{clabel}
                        </button>
                      ))}
                      {alertOpen[g.key] && !g.children.length && <div className="nav-leaf-empty">Nothing here yet</div>}
                    </div>
                  ))}
                </div>
              )}
              </Fragment>
              ))}
            </div>
          );
        })}

        <div className="side-footer">
          {!menuCollapsed && <><div>{profile.full_name || "RBTL User"}</div><small>{manager ? "Manager" : "Driver"} account</small></>}
          <button onClick={signOut} title="Sign out" aria-label="Sign out">
            {menuCollapsed ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M10 17l5-5-5-5m5 5H3m12-9h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/></svg> : "Sign out"}
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="top">
          <div>
            <small>RBTL / OPERATIONS</small>
            <h1>{pageTitles[tab]}</h1>
          </div>

          <div className="header-actions">
            {!opsTab && tab !== "concessions" && tab !== "import" && <div className="header-dates">
              <label>{tab === "daily" || tab === "clearquote" || (manager && tab === "overview") ? "Report date" : "From"}
                <input type="date" value={from} max={tab === "daily" || tab === "clearquote" || (manager && tab === "overview") ? undefined : to} onChange={e => {
                  const date = e.target.value;
                  if (!date) return;
                  setFrom(date); setDailyDate(date); setCqDate(date);
                  if (tab === "daily" || tab === "clearquote" || (manager && tab === "overview")) setTo(date);
                }} />
              </label>
              {tab !== "daily" && tab !== "clearquote" && !(manager && tab === "overview") && <label>To<input type="date" value={to} min={from} onChange={e => {if(e.target.value) setTo(e.target.value);}} /></label>}
            </div>}
            <span className="role">{manager ? "MANAGER" : "DRIVER"} ACCESS</span>
          </div>
        </header>

        {!opsTab && tab !== "concessions" && tab !== "clearquote" && !(manager && tab === "overview") && <section className="filters">
          <label>
            Vehicle
            <select
              value={vehicle}
              onChange={(e) =>
                setVehicle(e.target.value)
              }
            >
              <option value="">
                All vehicles
              </option>
              {registrations.map((reg) => (
                <option key={reg} value={reg}>
                  {reg}
                </option>
              ))}
            </select>
          </label>

          {manager && (
            <label>
              Driver
              <select
                value={driver}
                onChange={(e) =>
                  setDriver(e.target.value)
                }
              >
                <option value="">
                  All drivers
                </option>
                {driverOptions.map((name) => (
                  <option
                    key={name}
                    value={name}
                  >
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {tab === "alerts" && (
            <label>
              Alert type
              <select
                value={alertType}
                onChange={(e) =>
                  setAlertType(e.target.value)
                }
              >
                <option value="">
                  All alerts
                </option>
                {alertTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
          )}

        {tab === "inspections" && (
            <label>
              Result
              <select
                value={result}
                onChange={(e) =>
                  setResult(e.target.value)
                }
              >
                <option value="">
                  All results
                </option>
                <option value="PASSED">
                  PASSED
                </option>
                <option value="FAILED">
                  FAILED
                </option>
              </select>
            </label>
          )}

          <button
            className="refresh"
            onClick={load}
          >
            Refresh
          </button>
        </section>}

        {manager && tab === "working-hours" && <WorkingHours />}
        {manager && tab === "fleet" && <FleetManagement db={db} />}
        {manager && tab === "rota" && <Rota db={db} />}
        {manager && tab === "weekly" && <WeeklyOverview db={db} onEdit={() => setTab("capacity")} />}
        {manager && tab === "capacity" && <CapacityPlanning db={db} />}
        {manager && tab === "collections" && <Collections db={db} />}
        {manager && tab === "drivers" && <DriverStatus db={db} />}
        {manager && tab === "scorecard" && <Scorecard db={db} />}
        {manager && tab === "netradyne-flags" && <div className="panel"><div className="panel-head"><h2>Netradyne</h2></div><p className="empty">Coming soon: driver flagging from Netradyne.</p></div>}
        {manager && tab === "operations" && <DailyOperations db={db} />}
        {manager && tab === "alert-settings" && <AlertSettings db={db} selected={alertSel} />}
        {manager && tab === "availability" && <Availability db={db} />}
        {manager && tab === "concessions" && <ConcessionsPanel />}

        {manager && tab === "overview" && (() => {
          const ready = !loading && !error && from === cqDate && to === cqDate;
          const rows = cqReport.filter(r => r.assigned).map(r => ({
            ...r,
            dvic: inspections.some(i => text(i.inspection_date) === cqDate && regKey(i.registration) === r.registration),
            alerts: alerts.filter(a => text(a.alert_date) === cqDate && regKey(a.registration) === r.registration).reduce((sum,a) => sum + (Number(a.event_count) || 0), 0),
          }));
          const status = (ok: boolean, available: boolean) => <span className="pill" style={{background: !available ? "#e2e8f0" : ok ? "#dcfce7" : "#fee2e2", color: !available ? "#475569" : ok ? "#166534" : "#b91c1c"}}>{!available ? "Unknown" : ok ? "Completed" : "Outstanding"}</span>;
          // Driver column: shows who really drove (manual choice, or the driver who did the DVIC check), and lets a manager pick one.
          const driverCell = (r: any) => {
            const ov = overrideName(r.registration, cqDate);
            const auto = !!ov && !manualOverrides.some(o => regKey(o.registration) === r.registration && text(o.assignment_date) === cqDate);
            const single = r.driver !== "—" && !String(r.driver).includes(", ") ? String(r.driver) : "";
            const current = ov || single;
            const options = current && !driverOptions.includes(current) ? [current, ...driverOptions] : driverOptions;
            return (
              <td>
                <select
                  value={current}
                  disabled={!!savingKey}
                  style={{ minWidth: "230px" }}
                  onChange={e => void saveOverride(cqDate, r.registration, e.target.value)}
                >
                  <option value="">{current ? "Choose driver…" : r.driver === "—" ? "Assign driver…" : r.driver}</option>
                  {options.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
                {auto && <small className="muted"> via DVIC check</small>}
              </td>
            );
          };
          const metrics = [
            ["VANS ON ROAD", ready ? rows.length : "—", "#e6efff"],
            ["AMAZON DVIC COMPLETED", ready ? `${rows.filter(r => r.dvic).length} / ${rows.length}` : "—", "#e6efff"],
            ["CLEARQUOTE COMPLETED", cqMetricsReady ? `${cqDone} / ${cqRequired}` : "—", "#79e5b5"],
            ["CLEARQUOTE OUTSTANDING", cqMetricsReady ? cqRequired-cqDone : "—", "#ff929e"],
            ["NETRADYNE ALERTS", ready ? alertCount : "—", "#e6efff"],
            ["CLEARQUOTE COMPLIANCE", cqMetricsReady && cqRequired ? `${(100*cqDone/cqRequired).toFixed(2)}%` : "—", "#e6efff"],
          ];
          return <>
            <section className="filters">
              
              <label>Vehicle<select value={vehicle} onChange={e => setVehicle(e.target.value)}><option value="">All vehicles</option>{registrations.map(r => <option key={r}>{r}</option>)}</select></label>
              <label>Driver<select value={driver} onChange={e => setDriver(e.target.value)}><option value="">All drivers</option>{driverOptions.map(n => <option key={n}>{n}</option>)}</select></label>
              <button className="refresh" onClick={() => {setCqRefresh(v => v+1);void load();}}>Refresh</button>
            </section>
            {cqError && <p className="error">ClearQuote: {cqError}</p>}
            <section className="metrics" style={{gridTemplateColumns:"repeat(6,minmax(0,1fr))",gap:"12px"}}>{metrics.map(([label,value,color]) => <div key={label}><small>{label}</small><strong style={{color: String(color)}}>{value}</strong></div>)}</section>
            <section className="panel">
              <div className="panel-head"><h2>Daily vehicle status</h2><span>{cqLastSync ? `ClearQuote record sync: ${new Date(cqLastSync).toLocaleString("en-GB",{timeZone:"Europe/London"})}` : "ClearQuote sync time unavailable"}</span></div>
              <div style={{padding:"12px 22px"}}><label><input type="checkbox" checked={overviewOutstanding} onChange={e => setOverviewOutstanding(e.target.checked)} /> Outstanding checks only</label><p className="muted">Vans on road uses recorded assignments, not live GPS. Outstanding means no matching completed record was returned. Alerts total includes matching unassigned alert records. Refreshes every 15 minutes while open.</p></div>
              <div className="table-wrap"><table><thead><tr>{["Registration","Driver","Amazon DVIC","ClearQuote","Netradyne alerts"].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{ready && rows.filter(r => !overviewOutstanding || !r.dvic || (cqMetricsReady && !r.completed)).map(r => <tr key={r.registration}><td><b>{r.registration}</b></td>{driverCell(r)}<td>{status(r.dvic,ready)}</td><td>{status(r.completed,cqMetricsReady)}</td><td>{r.alerts}</td></tr>)}</tbody></table></div>
              {!ready && <p className="empty">Waiting for fleet data.</p>}
              {ready && !rows.length && <p className="empty">No assigned vehicles match this selection.</p>}
            </section>
          </>;
        })()}

        {manager && tab === "clearquote" && (
          <>
            <div style={{display:"flex",marginBottom:12}}>
              {(["daily","weekly"] as const).map((v, i) => <button key={v} type="button" onClick={() => setCqView(v)} style={{padding:"7px 16px",border:"1px solid #ffffff30",background:cqView === v ? "#3b5b8a" : "#1c2b40",color:"#e2e8f0",fontSize:13,cursor:"pointer",borderRadius:i === 0 ? "8px 0 0 8px" : "0 8px 8px 0"}}>{v === "daily" ? "Daily" : "Weekly"}</button>)}
            </div>
            {cqView === "weekly" ? <ClearQuoteWeekly db={db} /> : <>
            <section className="filters">
              
              <label>Vehicle<select value={vehicle} onChange={e => setVehicle(e.target.value)}><option value="">All vehicles</option>{cqRegistrations.map(r => <option key={r}>{r}</option>)}</select></label>
              <label>Driver<select value={driver} onChange={e => setDriver(e.target.value)}><option value="">All drivers</option>{driverOptions.map(n => <option key={n}>{n}</option>)}</select></label>
              <label><input type="checkbox" checked={cqOutstanding} onChange={e => setCqOutstanding(e.target.checked)} /> Outstanding only</label>
              <button className="refresh" onClick={() => { setCqRefresh(v => v + 1); void load(); }}>Refresh</button>
            </section>
            {cqError && <p className="error">ClearQuote: {cqError}</p>}
            {cqLoading && <p className="muted">Loading ClearQuote inspections…</p>}
            <section className="metrics">
              <div><small>ASSIGNED VEHICLES</small><strong>{cqMetricsReady ? cqRequired : "—"}</strong></div>
              <div><small>COMPLETED</small><strong>{cqMetricsReady ? cqDone : "—"}</strong></div>
              <div><small>OUTSTANDING</small><strong>{cqMetricsReady ? cqRequired - cqDone : "—"}</strong></div>
              <div><small>COMPLIANCE</small><strong>{cqMetricsReady && cqRequired ? `${(100*cqDone/cqRequired).toFixed(2)}%` : "—"}</strong></div>
            </section>
            <section className="panel">
              <div className="panel-head"><h2>Daily vehicle checks</h2><span>{cqLastSync ? `Latest record sync: ${new Date(cqLastSync).toLocaleString("en-GB", {timeZone:"Europe/London"})}` : "No sync timestamp available"}</span></div>
              <p className="muted" style={{padding:"12px 22px"}}>Compliance uses assigned vehicles and completed Daily Checks for the selected date. Outstanding means no completed check was returned, not proof that a check was never performed. Driver names are matched by vehicle and date.</p>
              <div className="table-wrap"><table><thead><tr>{["Registration","Driver","Assigned","Time","ClearQuote","New damage","Existing damage","Checklist alert"].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>
              {cqMetricsReady && cqReport.filter(r => !cqOutstanding || (r.assigned && !r.completed)).map(r => <tr key={r.registration}>
                <td><b>{r.registration}</b></td><td>{r.driver}</td><td>{r.assigned ? "Yes" : "No"}</td><td>{text(r.latest?.inspection_time) || "—"}</td>
                <td><span className={r.completed ? "pill" : r.assigned ? "pill danger" : "pill"} style={r.completed ? {background:"#dcfce7",color:"#166534"} : undefined}>{r.completed ? "Completed" : r.assigned ? "Outstanding" : "Not assigned"}</span></td>
                <td>{r.newDamage ? "Yes" : r.latest?.new_damage === false ? "No" : "—"}</td><td>{r.existingDamage ? "Yes" : r.latest?.existing_damage === false ? "No" : "—"}</td><td>{r.checklist ? "Yes" : r.latest?.checklist_alert === false ? "No" : "—"}</td>
              </tr>)}
              </tbody></table></div>
              {!cqMetricsReady && <p className="empty">Waiting for successful inspection and assignment data.</p>}
              {cqMetricsReady && !cqReport.filter(r => !cqOutstanding || (r.assigned && !r.completed)).length && <p className="empty">No matching vehicles.</p>}
            </section>
            </>}
          </>
        )}

        {tab === "daily" && (
          <section className="panel" style={{ marginBottom: 24 }}>
            <div className="panel-head">
              <h2>Daily Netradyne alert breakdown</h2>
              <span>{dailyRows.length} van / driver rows</span>
            </div>
            <div style={{ padding: "18px 22px", display: "flex", flexWrap: "wrap", gap: 18, alignItems: "end" }}>
              
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox" checked={hideZeroAlertDrivers}
                  onChange={(e) => setHideZeroAlertDrivers(e.target.checked)} />
                Hide drivers with zero selected alerts
              </label>
              <button type="button" className="refresh" onClick={exportDailyCsv}>Export CSV</button>
              <button type="button" className="refresh" onClick={() => setShowDailyFilters((v) => !v)}>
                {showDailyFilters ? "Hide alert filters" : `Alert filters (${shownDailyTypes.length}/${dailyAlertTypes.length})`}
              </button>
            </div>
            {showDailyFilters && (
              <div style={{ padding: "0 22px 18px" }}>
                <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
                  <button type="button" className="refresh" onClick={() => setHiddenAlertTypes([])}>Show all</button>
                  <button type="button" className="refresh" onClick={() => setHiddenAlertTypes([...dailyAlertTypes])}>Clear all</button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
                  {dailyAlertTypes.map((type) => (
                    <label key={type} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 13 }}>
                      <input type="checkbox" checked={!hiddenAlertTypes.includes(type)}
                        onChange={(e) => setHiddenAlertTypes((old) =>
                          e.target.checked ? old.filter((t) => t !== type) : [...old, type]
                        )} />
                      {type}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <p className="muted" style={{ padding: "0 22px 12px", margin: 0 }}>
              {dailyRows.length} rows · {dailyTotal} selected alerts · {dailyAllTotal} all alerts.
              Click any column heading to sort. Unassigned alerts can be allocated using the driver dropdown below.
            </p>
            <div className="table-wrap" style={{ overflowX: "auto", maxWidth: "100%" }}>
              <table style={{ minWidth: "max-content", borderCollapse: "separate", borderSpacing: 0 }}>
                <thead><tr>
                  {[
                    ["date", "Date"], ["registration", "Registration"], ["driver", "Driver"],
                  ].map(([key, label], index) => (
                    <th key={key} onClick={() => changeDailySort(key)}
                      style={{ cursor: "pointer", position: "sticky", left: index === 0 ? 0 : index === 1 ? 115 : 255,
                        zIndex: 4, minWidth: index === 2 ? 220 : index === 1 ? 140 : 115,
                        background: "#243952", whiteSpace: "nowrap" }}>
                      {label} {dailySort === key ? (dailySortDesc ? "▼" : "▲") : ""}
                    </th>
                  ))}
                  {shownDailyTypes.map((type) => (
                    <th key={type} onClick={() => changeDailySort(type)}
                      style={{ cursor: "pointer", whiteSpace: "nowrap", textAlign: "center", background: "#243952" }}>
                      {type} {dailySort === type ? (dailySortDesc ? "▼" : "▲") : ""}
                    </th>
                  ))}
                  <th onClick={() => changeDailySort("total")}
                    style={{ cursor: "pointer", background: "#243952", textAlign: "center" }}>
                    Selected alerts {dailySort === "total" ? (dailySortDesc ? "▼" : "▲") : ""}
                  </th>
                  <th onClick={() => changeDailySort("allTotal")}
                    style={{ cursor: "pointer", background: "#243952", textAlign: "center" }}>
                    All alerts {dailySort === "allTotal" ? (dailySortDesc ? "▼" : "▲") : ""}
                  </th>
                </tr></thead>
                <tbody>
                  {dailyRows.map((row) => {
                    const zero = dailyCount(row) === 0;
                    const background = zero ? "#163a38" : "#17263a";
                    return (
                      <tr key={`${row.date}|${row.registration}|${row.driverName}`}
                        style={{ background }}>
                        {[row.date, row.registration, row.driverName].map((value, index) => (
                          <td key={index} style={{ position: "sticky", left: index === 0 ? 0 : index === 1 ? 115 : 255,
                            minWidth: index === 2 ? 220 : index === 1 ? 140 : 115,
                            background, zIndex: 2, whiteSpace: "nowrap" }}>
                            {index === 1 ? <b>{value}</b> :
                              index === 2 && row.driverName === "Unassigned" && dailyAllCount(row) > 0 && manager ? (
                                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                                  <span>Unassigned</span>
                                  <select aria-label={`Assign all ${row.registration} alerts for ${row.date}`}
                                    value="" disabled={!!savingKey}
                                    onChange={(e) => {
                                      if (e.target.value) void saveOverride(row.date, row.registration, e.target.value);
                                    }}>
                                    <option value="">Assign all to driver…</option>
                                    {driverOptions.map((name) => (
                                      <option key={name} value={name}>{name}</option>
                                    ))}
                                  </select>
                                </div>
                              ) : value}
                          </td>
                        ))}
                        {shownDailyTypes.map((type) => (
                          <td key={type} style={{ textAlign: "center" }}>{row.counts[type] || 0}</td>
                        ))}
                        <td style={{ textAlign: "center", fontWeight: 700 }}>{dailyCount(row)}</td>
                        <td style={{ textAlign: "center", fontWeight: 700 }}>{dailyAllCount(row)}</td>
                      </tr>
                    );
                  })}
                  {dailyRows.length > 0 && (
                    <tr style={{ background: "#243952", fontWeight: 700 }}>
                      <td colSpan={3} style={{ position: "sticky", left: 0, background: "#243952", zIndex: 3 }}>TOTAL</td>
                      {shownDailyTypes.map((type) => (
                        <td key={type} style={{ textAlign: "center" }}>{dailyColumnTotal(type)}</td>
                      ))}
                      <td style={{ textAlign: "center" }}>{dailyTotal}</td>
                      <td style={{ textAlign: "center" }}>{dailyAllTotal}</td>
                    </tr>
                  )}
                </tbody>
              </table>
              {!dailyRows.length && <p className="empty">No matching drivers or alerts for this date.</p>}
            </div>
          </section>
        )}

        {tab === "daily" && saveMessage && <p className="muted">{saveMessage}</p>}

        {!opsTab && tab !== "concessions" && error && (
          <p className="error">{error}</p>
        )}

        {!opsTab && tab !== "concessions" && loading && (
          <p className="muted">
            Loading fleet data…
          </p>
        )}

        {manager &&
          tab === "alerts" &&
          unassignedAlerts.length > 0 && (
            <section className="panel">
              <div className="panel-head">
                <h2>
                  Unassigned Netradyne alerts
                </h2>
                <span>
                  {unassignedAlerts.length} van/date groups
                </span>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Registration</th>
                      <th>Alerts</th>
                      <th>
                        Assign all alerts to driver
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {unassignedAlerts.map((item) => (
                      <tr
                        key={
                          item.date +
                          "|" +
                          item.registration
                        }
                      >
                        <td>{item.date}</td>
                        <td>
                          <b>{item.registration}</b>
                        </td>
                        <td>{item.count}</td>
                        <td>
                          <select
                            defaultValue=""
                            disabled={!!savingKey}
                            onChange={(e) => {
                              if (e.target.value) {
                                void saveOverride(
                                  item.date,
                                  item.registration,
                                  e.target.value
                                );
                              }
                            }}
                          >
                            <option value="">
                              Select driver…
                            </option>

                            {driverOptions.map(
                              (name) => (
                                <option
                                  key={name}
                                  value={name}
                                >
                                  {name}
                                </option>
                              )
                            )}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {saveMessage && (
                <p className="muted">
                  {saveMessage}
                </p>
              )}
            </section>
          )}

        {((!manager && tab === "overview") ||
          tab === "vans") && (
          <>
            <section className="metrics">
              <div>
                <small>
                  ACTIVE VEHICLES
                </small>
                <strong>
                  {activeVehicleCount}
                </strong>
              </div>

              <div>
                <small>
                  DVIC INSPECTIONS
                </small>
                <strong>
                  {dvicCount}
                </strong>
              </div>

              <div>
                <small>
                  NETRADYNE EVENTS
                </small>
                <strong>
                  {alertCount}
                </strong>
              </div>

              <div>
                <small>
                  VANS WITH ACTIVITY
                </small>
                <strong>
                  {vanCount}
                </strong>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>
                  Vehicle performance
                </h2>
                <span>
                  Selected date range
                </span>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Registration</th>
                      <th>Driver</th>
                      <th>DVICs</th>
                      <th>Alerts</th>
                    </tr>
                  </thead>

                  <tbody>
                    {breakdown.map((row) => (
                      <tr
                        key={row.registration}
                      >
                        <td>
                          <b>
                            {row.registration}
                          </b>
                        </td>
                        <td>
                          {row.driver}
                        </td>
                        <td>
                          {row.inspections}
                        </td>
                        <td>
                          <span
                            className={
                              row.alerts
                                ? "pill danger"
                                : "pill"
                            }
                          >
                            {row.alerts}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {!breakdown.length && (
                  <p className="empty">
                    No matching records.
                  </p>
                )}
              </div>
            </section>
          </>
        )}

        {tab === "inspections" && (
          <section className="panel">
            <div className="panel-head">
              <h2>
                Inspection history
              </h2>
              <span>
                {dvicCount} records
              </span>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {[
                      "Date",
                      "Time",
                      "Registration",
                      "Driver",
                      "Inspector ID",
                      "Result",
                      "Inspection ID",
                    ].map((heading) => (
                      <th key={heading}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {uniqueInspections.map(
                    (i) => (
                      <tr
                        key={
                          "inspection-" +
                          text(i.id)
                        }
                      >
                        <td>
                          {text(i.inspection_date)}
                        </td>
                        <td>
                          {text(i.inspection_time)}
                        </td>
                        <td>
                          {text(i.registration)}
                        </td>
                        <td>
                          {inspectionDriver(i)}
                        </td>
                        <td>
                          {text(i.inspector_id)}
                        </td>
                        <td>
                          {text(i.result)}
                        </td>
                        <td>
                          {text(i.inspection_id)}
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {manager &&
          tab === "daily" &&
          unknownChecks.length > 0 && (
            <section className="panel">
              <div className="panel-head">
                <h2>DVIC checks by an unrecognised inspector ID</h2>
                <span>Choose who drove - used for that day's alerts</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Registration</th>
                      <th>Assigned</th>
                      <th>Inspector ID</th>
                      <th>Who drove it</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unknownChecks.map((o) => (
                      <tr key={`${text(o.assignment_date)}|${text(o.registration)}`}>
                        <td>{text(o.assignment_date)}</td>
                        <td>{text(o.registration)}</td>
                        <td>{text(o.was)}</td>
                        <td>{text(o.inspector_id)}</td>
                        <td>
                          <select
                            value=""
                            disabled={!!savingKey}
                            onChange={(e) =>
                              void saveOverride(text(o.assignment_date), text(o.registration), e.target.value)
                            }
                          >
                            <option value="">Choose driver…</option>
                            {driverOptions.map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

        {manager &&
          tab === "daily" &&
          autoOverrides.length > 0 && (
            <section className="panel">
              <div className="panel-head">
                <h2>Driver swaps found from DVIC checks</h2>
                <span>Automatic - used for alerts</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Registration</th>
                      <th>Assigned</th>
                      <th>Did the DVIC check (used)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {autoOverrides.map((o) => (
                      <tr key={`${text(o.assignment_date)}|${text(o.registration)}`}>
                        <td>{text(o.assignment_date)}</td>
                        <td>{text(o.registration)}</td>
                        <td>{text(o.was)}</td>
                        <td>{text(o.driver_name)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

        {manager &&
          tab === "daily" &&
          manualOverrides.length > 0 && (
            <section className="panel">
              <div className="panel-head">
                <h2>
                  Manual Netradyne assignments
                </h2>
                <span>
                  Change driver
                </span>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Registration</th>
                      <th>
                        Assigned driver
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {manualOverrides.map((o) => (
                      <tr
                        key={text(o.id)}
                      >
                        <td>
                          {text(o.assignment_date)}
                        </td>
                        <td>
                          {text(o.registration)}
                        </td>
                        <td>
                          <select
                            value={text(
                              o.driver_name
                            )}
                            disabled={!!savingKey}
                            onChange={(e) =>
                              void saveOverride(
                                text(
                                  o.assignment_date
                                ),
                                text(
                                  o.registration
                                ),
                                e.target.value
                              )
                            }
                          >
                            {driverOptions.map(
                              (name) => (
                                <option
                                  key={name}
                                  value={name}
                                >
                                  {name}
                                </option>
                              )
                            )}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

        {tab === "alerts" && (
          <section className="panel">
            <div className="panel-head">
              <h2>
                Alert history
              </h2>
              <span>
                {alertCount} events
              </span>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {[
                      "Date",
                      "Vehicle",
                      "Driver",
                      "Alert type",
                      "Description",
                      "Severity",
                      "Count",
                    ].map((heading) => (
                      <th key={heading}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {filteredAlerts.map(
                    (a) => (
                      <tr
                        key={text(a.id)}
                      >
                        <td>
                          {text(a.alert_date)}
                        </td>
                        <td>
                          {text(a.registration)}
                        </td>
                        <td>
                          {alertDriverName(a)}
                        </td>
                        <td>
                          {text(a.alert_type)}
                        </td>
                        <td>
                          {text(a.description)}
                        </td>
                        <td>
                          {text(a.severity)}
                        </td>
                        <td>
                          {text(a.event_count)}
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === "assignments" && (
          <section className="panel">
            <div className="panel-head">
              <h2>
                Vehicle assignments
              </h2>
              <span>
                {filteredAssignments.length} records
              </span>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {[
                      "Date",
                      "Registration",
                      "Driver",
                      "Inspector ID",
                    ].map((heading) => (
                      <th key={heading}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {filteredAssignments.map(
                    (a) => (
                      <tr
                        key={text(a.id)}
                      >
                        <td>
                          {text(a.assignment_date)}
                        </td>
                        <td>
                          {text(a.registration)}
                        </td>
                        <td>
                          {assignmentName(a)}
                        </td>
                        <td>
                          {text(a.inspector_id)}
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === "import" &&
          manager && (
            <section className="panel import">
              <h2>
                Import Google Sheets CSV exports
              </h2>

              <p>
                Export each sheet as CSV, then
                upload it here. Importing does
                not delete existing data.
              </p>

              {[
                ["vehicles", "Vehicle Map"],
                [
                  "inspections",
                  "Driver Assignments (DVIC)",
                ],
                [
                  "alerts",
                  "Netradyne Data",
                ],
                [
                  "assignments",
                  "Driver assignments mapping",
                ],
              ].map(([kind, label]) => (
                <label
                  key={kind}
                  className="upload"
                >
                  {label}
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    disabled={uploading}
                    onChange={(e) =>
                      upload(e, kind)
                    }
                  />
                </label>
              ))}

              <p className="muted">
                Driver accounts must be linked
                to their inspector IDs before
                their records become visible.
              </p>

              <p>
                {uploadMessage}
              </p>
            </section>
          )}
      </main>
    </div>
  );
}

function ConcessionsPanel() {
  const db = useMemo(() => browserClient(), []);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState("");
  const [driver, setDriver] = useState("");
  const [period, setPeriod] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [gallery, setGallery] = useState(false);
  const [photo, setPhoto] = useState("");
  const [breakdown, setBreakdown] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    async function loadConcessions() {
      if (busy || controller.signal.aborted) return;
      busy = true;
      setLoading(true);
      setError("");
      try {
        const { data } = await db.auth.getSession();
        const token = data.session?.access_token;
        const response = await fetch("/api/concessions", {
          cache: "no-store", credentials: "same-origin",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
        });
        const json = await response.json();
        if (!response.ok || !json.success || !Array.isArray(json.concessions)) {
          throw new Error(json.error || "Unable to load concessions");
        }
        if (!controller.signal.aborted) {
          setRows(json.concessions);
          setLoaded(new Date().toISOString());
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setRows([]);
          setLoaded("");
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        busy = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadConcessions();
    const timer = window.setInterval(loadConcessions, 15 * 60 * 1000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [db, refresh]);
  const dateOf = (r: Row) => text(r.concession_date || r.concession_creationdatetime_iniso).slice(0,10);
  const today = new Date(new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()) + "T12:00:00Z");
  const start = new Date(today); start.setUTCDate(start.getUTCDate() - start.getUTCDay() - (period === "previous" ? 7 : 0));
  const end = new Date(start); end.setUTCDate(end.getUTCDate()+6);
  const lo = period === "custom" ? from : start.toISOString().slice(0,10);
  const hi = period === "custom" ? to : end.toISOString().slice(0,10);
  const dated = rows.filter(r => period === "all" || (dateOf(r) && (!lo || dateOf(r)>=lo) && (!hi || dateOf(r)<=hi)));
  const drivers = [...new Set(dated.map(r => text(r.driver_name)).filter(Boolean))].sort();
  const query = search.trim().toLowerCase();
  const filtered = dated.filter(r => (!driver || text(r.driver_name) === driver) && (!query || [r.tracking_id,r.concession_id,r.driver_name,r.transporter_id].some(v=>text(v).toLowerCase().includes(query))))
    .sort((a,b)=>dateOf(b).localeCompare(dateOf(a)) || text(b.concession_date || b.concession_creationdatetime_iniso).localeCompare(text(a.concession_date || a.concession_creationdatetime_iniso)) || Number(b.id)-Number(a.id));
  const fmt = (v: unknown) => { const d = new Date(text(v)); return v && !Number.isNaN(d.getTime()) ? d.toLocaleString("en-GB",{timeZone:"Europe/London"}) : "—"; };
  const imageOf = (r: Row) => { const v=text(r.photo_url); return v.startsWith("/api/concession-photo/") && !v.includes("..") ? v : ""; };
  const counts = drivers.map(name=>({name,count:filtered.filter(r=>text(r.driver_name)===name).length})).filter(x=>x.count).sort((a,b)=>b.count-a.count);
  return <>
    <section className="filters">
      <label>Period<select value={period} onChange={e=>{setPeriod(e.target.value);setDriver("");}}><option value="all">All imported records</option><option value="current">Current week</option><option value="previous">Previous week</option><option value="custom">Custom dates</option></select></label>
      {period==="custom" && <><label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label></>}
      <label>Driver<select value={driver} onChange={e=>setDriver(e.target.value)}><option value="">All drivers</option>{drivers.map(n=><option key={n}>{n}</option>)}</select></label>
      <label>Search<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Tracking ID or driver"/></label>
      <button className="refresh" onClick={()=>setRefresh(v=>v+1)}>Refresh</button>
    </section>
    {error && <p className="error">{error}</p>}{loading && <p className="muted">Loading concessions…</p>}
    <section className="metrics">
      <div><small>LOADED CONCESSIONS</small><strong>{loaded?rows.length:"—"}</strong></div>
      <div><small>DRIVERS AFFECTED</small><strong>{loaded?counts.length:"—"}</strong></div>
      <div><small>MATCHING CONCESSIONS</small><strong>{loaded?filtered.length:"—"}</strong></div>
      <div><small>CONFIRMED STRIP-OUTS</small><strong>{filtered.some(r=>typeof r.confirmed_strip_out==="boolean")?filtered.filter(r=>r.confirmed_strip_out===true).length:"—"}</strong></div>
    </section>
    <section className="panel"><div className="panel-head"><h2>Delivered Not Received</h2><span>{loaded?`Last fetched: ${fmt(loaded)}`:"Not loaded"}</span></div>
      <div style={{padding:16,display:"flex",gap:12,flexWrap:"wrap"}}><button className="refresh" onClick={()=>setGallery(false)}>Table</button><button className="refresh" onClick={()=>setGallery(true)}>Gallery</button><button className="refresh" onClick={()=>setBreakdown(v=>!v)}>Driver breakdown</button></div>
      <p className="muted" style={{padding:"0 22px"}}>Date filters use concession date (Sunday–Saturday). {rows.filter(r=>!dateOf(r)).length} records have no concession date and appear only in All imported records. Missing details are not inferred. Refreshes every 15 minutes while open.</p>
      {breakdown && <div className="table-wrap"><table><thead><tr><th>Driver</th><th>Concessions</th></tr></thead><tbody>{counts.map(x=><tr key={x.name}><td>{x.name}</td><td>{x.count}</td></tr>)}</tbody></table></div>}
      {gallery ? <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",gap:16,padding:20}}>{filtered.map(r=><article key={text(r.id)} style={{border:"1px solid #40536b",borderRadius:12,padding:14}}>{imageOf(r)?<button onClick={()=>setPhoto(imageOf(r))} style={{width:"100%"}}><img src={imageOf(r)} alt="Delivery evidence" style={{width:"100%",height:220,objectFit:"contain"}}/></button>:<div style={{height:160,display:"grid",placeItems:"center",background:"#23354c"}}>Photograph unavailable</div>}<h3>{text(r.driver_name)}</h3><p>{text(r.tracking_id)}</p><p>Delivered: {fmt(r.delivery_date || r.delivery_datetime_iso)}</p><p>Concession: {fmt(r.concession_date || r.concession_creationdatetime_iniso)}</p><p>Preference: {text(r.delivery_preference)||"—"}</p><p>Drop-off: {text(r.drop_off_method)||"—"}</p><p>GPS: {r.gps_distance_m!=null?`${text(r.gps_distance_m)} m`:"—"}</p><p>Type: {text(r.concession_type)||"—"}</p></article>)}</div>:<div className="table-wrap"><table><thead><tr>{["Driver","Tracking ID","Delivery date","Concession date","Type","Preference","Drop-off","GPS (m)","Strip-out"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{filtered.map(r=><tr key={text(r.id)}><td><b>{text(r.driver_name)}</b></td><td>{text(r.tracking_id)}</td><td>{fmt(r.delivery_date || r.delivery_datetime_iso)}</td><td>{fmt(r.concession_date || r.concession_creationdatetime_iniso)}</td><td>{text(r.concession_type)||"—"}</td><td>{text(r.delivery_preference)||"—"}</td><td>{text(r.drop_off_method)||"—"}</td><td>{r.gps_distance_m==null?"—":text(r.gps_distance_m)}</td><td>{r.confirmed_strip_out===true?"Confirmed":r.confirmed_strip_out===false?"Not confirmed":"Unknown"}</td></tr>)}</tbody></table></div>}
      {loaded&&!filtered.length&&<p className="empty">No matching dated records.</p>}
    </section>
    {photo&&<div role="dialog" aria-modal="true" style={{position:"fixed",inset:0,zIndex:9999,background:"#000c",display:"grid",placeItems:"center"}}><button onClick={()=>setPhoto("")} style={{position:"absolute",top:20,right:20}}>Close</button><img src={photo} alt="Enlarged delivery evidence" style={{maxWidth:"90vw",maxHeight:"85vh"}}/></div>}
  </>;
}
