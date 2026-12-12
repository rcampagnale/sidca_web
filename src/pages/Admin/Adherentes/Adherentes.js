// src/pages/Admin/Adherentes/Adherentes.js
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "primereact/button";
import { Dialog } from "primereact/dialog";
import { Toast } from "primereact/toast";
import { InputText } from "primereact/inputtext";
import { Dropdown } from "primereact/dropdown";
import { InputTextarea } from "primereact/inputtextarea";
import { Tag } from "primereact/tag";
import { DataTable } from "primereact/datatable";
import { Column } from "primereact/column";
import { ConfirmDialog, confirmDialog } from "primereact/confirmdialog";
import { ProgressBar } from "primereact/progressbar";
import exportFromJSON from "export-from-json";
import * as XLSX from "xlsx";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
  getDocs,
} from "firebase/firestore";
import { db } from "../../../firebase/firebase-config";
import styles from "./Adherente.module.css";
import {
  buildStateUpdatePlan,
  commitOperationGroupsInBatches,
  commitStateUpdatePlan,
  normalizeDni,
  parseEstadoExcel,
  queryDocumentsByDni,
  resolveAdherentStates,
  validateDni,
} from "./adherentesStateService";

// ===== Colecciones =====
const ADHERENTES_COLLECTION = "adherentes";
const USUARIOS_COLLECTION = "usuarios";

// ===== Opciones de departamento =====
const DEPARTAMENTOS = [
  "Ambato","Ancasti","Andalgalá","Antofagasta de la Sierra","Belén","Capayán","Capital",
  "El Alto","Fray Mamerto Esquiú","La Paz","Paclín","Pomán","Santa María","Santa Rosa",
  "Tinogasta","Valle Viejo",
].map((d) => ({ label: d, value: d }));

// ===== Utils =====
const normalize = (t) =>
  (t ?? "").toString().trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const normalizeText = (t) => normalize(t);

const toSiNo = (v) =>
  typeof v === "boolean" ? (v ? "Sí" : "No")
  : ["si","sí","true","1"].includes(normalize(String(v ?? ""))) ? "Sí"
  : ["no","false","0"].includes(normalize(String(v ?? ""))) ? "No" : "—";

const afiliacionLabel = (n) => {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return "Sin dato";
  return num === 1 ? "1ª afiliación" : `${num}ª reafiliación`;
};

// ===== Normalización de Departamento =====
const depKey = (s) => normalize(String(s || "").replace(/[_-]+/g, " ").replace(/\s+/g, " "));
const toTitle = (s) =>
  (s || "").toString().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ")
  .replace(/\b\p{L}/gu, (m) => m.toUpperCase()).trim();
const DEP_MAP = new Map(DEPARTAMENTOS.map((o) => [depKey(o.value || o.label), o.value || o.label]));
const toCanonicalDepartamento = (v) => {
  if (!v) return "";
  const key = depKey(v);
  return DEP_MAP.get(key) || toTitle(String(v));
};

// ✅ “sí” genérico
const parseYes = (v) => {
  const s = normalize(String(v ?? ""));
  return ["1","true","si","sí","x","ok","marcar","habilitar"].includes(s);
};

// Map headers de Excel → claves internas
const headerKey = (h) => {
  const s = normalize(h).replace(/[^\w]/g, "");
  const map = {
    apellido: "apellido",
    apellidos: "apellido",
    nombre: "nombre",
    nombres: "nombre",
    dni: "dni",
    documento: "dni",
    departament: "departamento",
    departamento: "departamento",
    establecimiento: "establecimientos",
    establecimientos: "establecimientos",
    celular: "celular",
    telefono: "celular",
    tel: "celular",
    email: "email",
    observaciones: "observaciones",
    observacion: "observaciones",
    // ---- TÍTULO DE GRADO ----
    titulogrado: "tituloGrado",
    titulo: "tituloGrado",
    titulodegradonombredelacarrera: "tituloGrado",
    nroafiliacion: "nroAfiliacion",
    afiliacion: "nroAfiliacion",
    descuento: "descuento",
    // ✅ SI / adherente / habilitar
    si: "adherenteExcel",
    adherente: "adherenteExcel",
    habilitar: "adherenteExcel",
    // 🆕 motivo
    motivo: "motivo",
    razon: "motivo",
    razonmotivo: "motivo",
    // Estado en Excel
    estado: "estadoExcel",
    status: "estadoExcel",
  };
  if (map[s]) return map[s];
  if (s.includes("titulodegrado") || s.includes("titulogrado")) return "tituloGrado";
  return null;
};

const parseStateUpdateSheet = (sheetRows) => {
  const headers = (sheetRows[0] || []).map((h) => headerKey(String(h || "")));
  const idxMap = {};
  headers.forEach((key, index) => { if (key) idxMap[key] = index; });
  const getValue = (row, key) => {
    const index = idxMap[key];
    return index === undefined ? "" : row[index] ?? "";
  };
  const entries = [];
  const invalidDni = [];
  const invalidState = [];
  const emptyState = [];

  sheetRows.slice(1).forEach((row, index) => {
    const rawDni = getValue(row, "dni");
    const rawState = getValue(row, "estadoExcel");
    if (String(rawDni ?? "").trim() === "" && String(rawState ?? "").trim() === "") return;

    const dniValidation = validateDni(rawDni);
    if (!dniValidation.valid) {
      invalidDni.push({ rowNumber: index + 2, rawDni, reason: dniValidation.reason });
      return;
    }

    const parsedState = parseEstadoExcel(rawState);
    if (parsedState.kind === "empty") {
      emptyState.push({ rowNumber: index + 2, dni: dniValidation.value });
      return;
    }
    if (parsedState.kind === "invalid") {
      invalidState.push({ rowNumber: index + 2, dni: dniValidation.value, rawState });
      return;
    }

    entries.push({
      rowNumber: index + 2,
      rawDni,
      dni: dniValidation.value,
      requestedState: parsedState.value,
      requestedLabel: parsedState.value ? "Habilitado" : "No habilitado",
    });
  });

  const byDni = new Map();
  entries.forEach((entry) => {
    const list = byDni.get(entry.dni) || [];
    list.push(entry);
    byDni.set(entry.dni, list);
  });
  const duplicateDni = Array.from(byDni.entries())
    .filter(([, list]) => list.length > 1)
    .map(([dni, list]) => ({ dni, entries: list }));
  const duplicateSet = new Set(duplicateDni.map(({ dni }) => dni));

  return {
    entries,
    uniqueEntries: entries.filter((entry) => !duplicateSet.has(entry.dni)),
    invalidDni,
    invalidState,
    emptyState,
    duplicateDni,
    totalRows: Math.max(sheetRows.length - 1, 0),
  };
};

// ========= Helpers NUEVOAFILIADO =========
const findNuevoAfiliadoDocs = async (dni) => {
  const normalized = normalizeDni(dni);
  if (!normalized) return [];
  const result = await queryDocumentsByDni("nuevoAfiliado", [normalized], { concurrency: 1 });
  return result.docs;
};

// ========= Helpers USUARIOS =========
const FIELDS_USUARIOS = new Set([
  "apellido","nombre","dni","nroAfiliacion","tituloGrado","descuento",
  "departamento","establecimientos","celular","email","observaciones",
  "adherente","cotizante","activo","motivo",
]);
const pickUsuarios = (obj = {}) => {
  const out = {};
  for (const k of Object.keys(obj)) if (FIELDS_USUARIOS.has(k)) out[k] = obj[k];
  return out;
};
const findUsuariosDocs = async (dniInput) => {
  const dni = normalizeDni(dniInput);
  if (!dni) return [];
  const result = await queryDocumentsByDni(USUARIOS_COLLECTION, [dni], { concurrency: 1 });
  return result.docs;
};
const upsertUsuarioByDni = async (payload, { mirrorCreate = true } = {}) => {
  const dni = normalizeDni(payload?.dni);
  if (!dni) throw new Error("DNI obligatorio (usuarios).");
  const data = pickUsuarios({ ...payload, dni, departamento: toCanonicalDepartamento(payload?.departamento) });
  const docs = await findUsuariosDocs(dni);
  if (docs.length > 0) {
    await Promise.all(docs.map((d) => updateDoc(d.ref, data)));
    return { op: "updated", count: docs.length };
  } else if (mirrorCreate) {
    await addDoc(collection(db, USUARIOS_COLLECTION), data);
    return { op: "created", count: 1 };
  }
  return { op: "not_found", count: 0 };
};

const estadoInfo = (r) => r?.estadoResolucion || { status: "unknown", value: null };
const estadoEtiqueta = (r) => {
  const status = estadoInfo(r).status;
  if (status === "enabled") return "Habilitado";
  if (status === "disabled") return "No habilitado";
  if (status === "error") return "Error de consulta";
  if (status === "conflict") return "Conflicto";
  return "Sin estado";
};
const estadoSeverity = (r) => {
  const status = estadoInfo(r).status;
  if (status === "enabled") return "success";
  if (status === "disabled") return "danger";
  if (status === "error") return "warning";
  if (status === "conflict") return "danger";
  return "secondary";
};
const estadoReasonLabel = (r) => {
  const reason = estadoInfo(r).reason;
  if (reason === "missing-active") return "Documento sin campo activo";
  if (reason === "invalid-active") return "Campo activo inválido";
  if (reason === "not-found") return "Sin documento de destino";
  if (reason === "invalid-dni") return "DNI inválido";
  if (reason === "duplicate-documents") return "Documentos duplicados";
  if (reason === "contradictory-state") return "Estados contradictorios";
  if (reason === "query-error") return "Error de consulta";
  return "Estado no resoluble";
};
const estadoFuenteLabel = (sourceState) => {
  if (!sourceState || !sourceState.found) return "Sin documento";
  if (sourceState.conflict) return "Documentos duplicados";
  if (sourceState.reason === "invalid-active") return "Activo inválido";
  if (sourceState.reason === "missing-active") return "Activo ausente";
  if (typeof sourceState.value === "boolean") return sourceState.value ? "Habilitado" : "No habilitado";
  return "Sin estado resoluble";
};
const estadoDesincronizadoLabel = (r) => estadoInfo(r).desynchronized ? "Estados desincronizados" : "";
const puedeEstablecerEstado = (r) => {
  const estado = estadoInfo(r);
  return (estado.status === "unknown" || estado.desynchronized)
    && (estado.documents || []).length > 0
    && !estado.conflict
    && !estado.errors?.length;
};
const calcularResumenEstados = (items) => ({
  habilitados: items.filter((r) => estadoInfo(r).status === "enabled").length,
  noHabilitados: items.filter((r) => estadoInfo(r).status === "disabled").length,
  sinEstado: items.filter((r) => estadoInfo(r).status === "unknown").length,
  errores: items.filter((r) => estadoInfo(r).status === "error").length,
  conflictos: items.filter((r) => estadoInfo(r).status === "conflict").length,
  desincronizados: items.filter((r) => estadoInfo(r).desynchronized).length,
});

export default function Adherente() {
  const toast = useRef(null);
  const fileInputRef = useRef(null);
  const updateStatesFileInputRef = useRef(null);
  const importingRef = useRef(false);
  const snapshotVersionRef = useRef(0);
  const mountedRef = useRef(true);
  const lastConfirmedByDniRef = useRef(new Map());
  const stateResolutionRef = useRef({ statesByDni: new Map(), errors: [], totalQueries: 0 });

  // Base
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [stateResolution, setStateResolution] = useState({
    statesByDni: new Map(),
    errors: [],
    totalQueries: 0,
  });
  const [stateRefreshToken, setStateRefreshToken] = useState(0);
  const [stateQueryProgress, setStateQueryProgress] = useState(null);

  // Filtros
  const [busqueda, setBusqueda] = useState("");
  const [deptoSeleccionado, setDeptoSeleccionado] = useState(null);
  const [deptoAplicado, setDeptoAplicado] = useState(null);

  // Filtro Estado
  const [estadoSeleccionado, setEstadoSeleccionado] = useState(null);
  const [estadoAplicado, setEstadoAplicado] = useState(null);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);

  // Paginación
  const [first, setFirst] = useState(0);

  // Modal alta/edición
  const [visibleDialog, setVisibleDialog] = useState(false);
  const [editandoId, setEditandoId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [manualStateDialogVisible, setManualStateDialogVisible] = useState(false);
  const [manualStateRow, setManualStateRow] = useState(null);
  const [manualStateValue, setManualStateValue] = useState(true);
  const [manualStateCanEdit, setManualStateCanEdit] = useState(false);
  const [manualStateSaving, setManualStateSaving] = useState(false);

  // ⏳ Importando Excel
  const [importing, setImporting] = useState(false);
  const [importPercent, setImportPercent] = useState(0);
  const [importStage, setImportStage] = useState("Listo para importar");

  // Vista previa y ejecución independiente de Actualizar estados
  const [stateUpdatePreviewVisible, setStateUpdatePreviewVisible] = useState(false);
  const [stateUpdatePreview, setStateUpdatePreview] = useState(null);
  const [stateUpdating, setStateUpdating] = useState(false);
  const [stateUpdateProgress, setStateUpdateProgress] = useState({ completedBatches: 0, totalBatches: 0 });
  const [stateUpdateReport, setStateUpdateReport] = useState(null);

  // Inhabilitación masiva: operación independiente de filtros y paginación.
  const [bulkDisableVisible, setBulkDisableVisible] = useState(false);
  const [bulkDisableLoading, setBulkDisableLoading] = useState(false);
  const [bulkDisableRunning, setBulkDisableRunning] = useState(false);
  const [bulkDisablePreview, setBulkDisablePreview] = useState(null);
  const [bulkDisableProgress, setBulkDisableProgress] = useState({ completedBatches: 0, totalBatches: 0 });
  const [bulkDisableReport, setBulkDisableReport] = useState(null);
  const [bulkDisableError, setBulkDisableError] = useState("");

  stateResolutionRef.current = stateResolution;

  // 🧾 Resumen de importación (modal que NO se cierra solo)
  const [summaryVisible, setSummaryVisible] = useState(false);
  const [summaryRows, setSummaryRows] = useState([]);
  const [summaryCounts, setSummaryCounts] = useState({
    inserted: 0, updated: 0, skipped: 0,
  });

  const [form, setForm] = useState({
    apellido: "", nombre: "", dni: "", nroAfiliacion: "",
    tituloGrado: "", descuento: "", departamento: "",
    establecimientos: "", celular: "", email: "",
    observaciones: "", adherente: true, motivo: "",
  });

  // Modal Ver
  const [visibleVer, setVisibleVer] = useState(false);
  const [rowVer, setRowVer] = useState(null);

  // ====== Modal Cotizante ======
  const [cotzVisible, setCotzVisible] = useState(false);
  const [cotzRow, setCotzRow] = useState(null);
  const [cotzObs, setCotzObs] = useState("");
  const [cotzSaving, setCotzSaving] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const attachStateResolution = (baseRows, resolution) => baseRows.map((row) => {
    const dni = normalizeDni(row.dni);
    return {
      ...row,
      estadoResolucion: dni ? resolution.statesByDni.get(dni) : {
        status: "unknown",
        value: null,
        source: null,
        reason: "invalid-dni",
        foundInNuevo: false,
        foundInUsuarios: false,
        documents: [],
      },
    };
  });

  // ===== Suscripción a Adherentes + resolución masiva de activo =====
  useEffect(() => {
    setLoading(true);
    const base = collection(db, ADHERENTES_COLLECTION);
    const qRef = deptoAplicado ? query(base, where("departamento", "==", deptoAplicado)) : base;

    const unsub = onSnapshot(
      qRef,
      async (snap) => {
        const currentVersion = ++snapshotVersionRef.current;

        try {
          const baseRows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

          if (importingRef.current) {
            if (!mountedRef.current || currentVersion !== snapshotVersionRef.current) return;
            setRows(attachStateResolution(baseRows, stateResolutionRef.current));
            setLoading(false);
            return;
          }

          const resolution = await resolveAdherentStates(baseRows, {
            previousByDni: lastConfirmedByDniRef.current,
            onProgress: setStateQueryProgress,
          });

          resolution.statesByDni.forEach((state, dni) => {
            if (state.status === "enabled" || state.status === "disabled") {
              lastConfirmedByDniRef.current.set(dni, state);
            }
          });

          if (!mountedRef.current || currentVersion !== snapshotVersionRef.current) return;

          setStateResolution(resolution);
          setRows(attachStateResolution(baseRows, resolution));
          setLoading(false);
        } catch (e) {
          console.error("join nuevoAfiliado.activo:", e);

          if (!mountedRef.current || currentVersion !== snapshotVersionRef.current) return;

          const errorResolution = {
            statesByDni: new Map(
              snap.docs.map((d) => {
                const row = { id: d.id, ...d.data() };
                const dni = normalizeDni(row.dni);
                return [dni, {
                  status: "error",
                  value: lastConfirmedByDniRef.current.get(dni)?.value ?? null,
                  source: "error",
                  foundInNuevo: false,
                  foundInUsuarios: false,
                  documents: [],
                  errors: [e],
                }];
              }).filter(([dni]) => dni)
            ),
            errors: [e],
            totalQueries: 0,
          };
          setStateResolution(errorResolution);
          setRows(attachStateResolution(snap.docs.map((d) => ({ id: d.id, ...d.data() })), errorResolution));
          setLoading(false);
        }
      },
      (err) => {
        console.error("onSnapshot adherentes:", err);
        toast.current?.show({ severity: "error", summary: "Error", detail: "No se pudo leer la información." });
        setLoading(false);
      }
    );
    return () => unsub();
  }, [deptoAplicado, stateRefreshToken]);

  useEffect(() => setFirst(0), [deptoAplicado, estadoAplicado]);

  // ===== Búsqueda + filtro Estado =====
  const dataFiltrada = useMemo(() => {
    const s = normalizeText(busqueda).trim();
    let base = [...rows];
    if (deptoAplicado) {
      base = base.filter((r) => toCanonicalDepartamento(r.departamento) === deptoAplicado);
    }
    if (estadoAplicado !== null) base = base.filter((r) => estadoInfo(r).status === estadoAplicado);
    if (!s) return base;

    return base.filter((r) => {
      const establecimiento = r.establecimientos || r.establecimiento || "";
      const estadoTxt = estadoEtiqueta(r);
      const txt = normalizeText(
        `${r.apellido||""} ${r.nombre||""} ${r.dni||""} ${r.departamento||""} ${establecimiento} ${r.celular||""} ${r.email||""} ${estadoTxt} ${r.observaciones||""} ${r.tituloGrado||""} ${r.descuento||""} ${r.nroAfiliacion||""} ${r.motivo||""}`
      );
      return txt.includes(s);
    });
  }, [rows, busqueda, deptoAplicado, estadoAplicado]);

  const resumenGlobal = useMemo(() => calcularResumenEstados(rows), [rows]);
  const resumenVista = useMemo(() => calcularResumenEstados(dataFiltrada), [dataFiltrada]);
  const hayFiltrosActivos = Boolean(
    normalizeText(busqueda).trim() || deptoAplicado || estadoAplicado !== null
  );

  // ===== Exportar Excel =====
  const handleExportExcel = () => {
    const data = dataFiltrada.map((r) => ({
      Apellido: r.apellido || "", Nombre: r.nombre || "", DNI: r.dni || "",
      Afiliación: afiliacionLabel(r.nroAfiliacion),
      "Título de grado (nombre de la carrera)": r.tituloGrado || "",
      Descuento: toSiNo(r.descuento),
      Departamento: toCanonicalDepartamento(r.departamento),
      Establecimiento: r.establecimientos || r.establecimiento || "",
      Celular: r.celular || "", Email: r.email || "",
      Observaciones: r.observaciones || "", Motivo: r.motivo || "",
      Estado: estadoEtiqueta(r), Adherente: "Sí",
    }));
    exportFromJSON({ data, fileName: "adherentes", exportType: "xls" });
  };

  // ===== Importar Excel =====
  const handleClickImport = () => fileInputRef.current?.click();
  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportPercent(0);
    setImportStage("Leyendo archivo…");
    setSummaryRows([]);
    setSummaryCounts({ inserted: 0, updated: 0, skipped: 0 });
    setImporting(true);
    importingRef.current = true;

    try {
      await importExcel(file);
    } catch (err) {
      console.error("importExcel:", err);
      toast.current?.show({ severity: "error", summary: "Error", detail: "No se pudo importar el archivo." });
    } finally {
      importingRef.current = false;
      setImporting(false);
      e.target.value = "";
    }
  };

  const importExcel = async (file) => {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws) throw new Error("Hoja vacía");

    const sheetRows = XLSX.utils.sheet_to_json(ws, { header: 1 });
    if (!sheetRows.length) throw new Error("Sin datos");

    const headers = sheetRows[0].map((h) => headerKey(String(h || "")));
    const idxMap = {};
    headers.forEach((k, i) => { if (k) idxMap[k] = i; });

    const resumen = [];
    const prepared = [];
    const seenDnis = new Set();
    let skipped = 0;

    sheetRows.slice(1).forEach((arr, index) => {
      const getVal = (k) => {
        const i = idxMap[k];
        return i === undefined ? "" : arr[i] ?? "";
      };

      const apellido = String(getVal("apellido") || "").trim();
      const nombre = String(getVal("nombre") || "").trim();
      const dniValidation = validateDni(getVal("dni"));
      const dni = dniValidation.value;

      if (!apellido || !nombre || !dniValidation.valid) {
        skipped++;
        resumen.push({ apellido, nombre, dni: dni || String(getVal("dni") || ""), accion: !dniValidation.valid ? `Omitido (DNI inválido: ${dniValidation.reason})` : "Omitido (faltan campos)" });
        return;
      }

      if (seenDnis.has(dni)) {
        skipped++;
        resumen.push({ apellido, nombre, dni, accion: "Omitido (DNI duplicado en el archivo)" });
        return;
      }
      seenDnis.add(dni);

      const nroAf = (() => {
        const n = Number(getVal("nroAfiliacion"));
        return Number.isFinite(n) && n > 0 ? n : null;
      })();

      const flagAdherenteExcel = parseYes(getVal("adherenteExcel"));
      const estadoParsed = parseEstadoExcel(getVal("estadoExcel"));

      const payload = {
        apellido,
        nombre,
        dni,
        nroAfiliacion: nroAf,
        tituloGrado: String(getVal("tituloGrado") || "").trim(),
        descuento: String(getVal("descuento") || "").trim(),
        departamento: toCanonicalDepartamento(getVal("departamento")),
        establecimientos: String(getVal("establecimientos") || "").trim(),
        establecimiento: String(getVal("establecimientos") || "").trim(),
        celular: String(getVal("celular") || "").trim(),
        email: String(getVal("email") || "").trim(),
        observaciones: String(getVal("observaciones") || "").trim(),
        adherente: true,
        motivo: String(getVal("motivo") || "").trim(),
      };

      prepared.push({
        rowNumber: index + 2,
        apellido,
        nombre,
        dni,
        nroAf,
        payload,
        importPayload: Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== "" && value !== null && value !== undefined)),
        flagAdherenteExcel,
        estadoParsed,
      });
    });

    if (!prepared.length) {
      setImportPercent(100);
      setSummaryCounts({ inserted: 0, updated: 0, skipped, batches: 0, operations: 0 });
      setSummaryRows(resumen);
      setSummaryVisible(true);
      return;
    }

    setImportStage(`Consultando destinos para ${prepared.length} registros…`);
    setImportPercent(0);
    const dniList = prepared.map((entry) => entry.dni);
    const [adherentesResult, nuevoResult, usuariosResult] = await Promise.all([
      queryDocumentsByDni(ADHERENTES_COLLECTION, dniList),
      queryDocumentsByDni("nuevoAfiliado", dniList),
      queryDocumentsByDni(USUARIOS_COLLECTION, dniList),
    ]);
    const queryErrors = new Set([
      ...adherentesResult.errors.flatMap((item) => item.dnis),
      ...nuevoResult.errors.flatMap((item) => item.dnis),
      ...usuariosResult.errors.flatMap((item) => item.dnis),
    ]);
    const indexByDni = (docs) => {
      const index = new Map();
      docs.forEach((snapshot) => {
        const key = normalizeDni(snapshot.data()?.dni);
        if (key) index.set(key, [...(index.get(key) || []), snapshot]);
      });
      return index;
    };
    const adherentesByDni = indexByDni(adherentesResult.docs);
    const nuevoByDni = indexByDni(nuevoResult.docs);
    const usuariosByDni = indexByDni(usuariosResult.docs);
    const groups = [];
    let inserted = 0;
    let updated = 0;

    prepared.forEach((entry) => {
      if (queryErrors.has(entry.dni)) {
        resumen.push({ apellido: entry.apellido, nombre: entry.nombre, dni: entry.dni, accion: "Error de consulta: no se modificó" });
        return;
      }

      const operationsByPath = new Map();
      const addOperation = (operation) => {
        const key = operation.ref.path;
        const current = operationsByPath.get(key);
        if (!current) operationsByPath.set(key, operation);
        else operationsByPath.set(key, { ...current, data: { ...current.data, ...operation.data } });
      };
      const adherentDocs = adherentesByDni.get(entry.dni) || [];
      const nuevoDocs = nuevoByDni.get(entry.dni) || [];
      const usuariosDocs = usuariosByDni.get(entry.dni) || [];
      let newUsuarioRef = null;

      if (adherentDocs.length) {
        adherentDocs.forEach((snapshot) => addOperation({ type: "update", ref: snapshot.ref, data: entry.importPayload }));
        updated += adherentDocs.length;
      } else {
        const ref = doc(collection(db, ADHERENTES_COLLECTION));
        addOperation({ type: "set", ref, data: entry.payload });
        inserted += 1;
      }

      const usuarioPayload = pickUsuarios(entry.importPayload);
      if (usuariosDocs.length) {
        usuariosDocs.forEach((snapshot) => addOperation({ type: "update", ref: snapshot.ref, data: usuarioPayload }));
      } else {
        newUsuarioRef = doc(collection(db, USUARIOS_COLLECTION));
        addOperation({ type: "set", ref: newUsuarioRef, data: { dni: entry.dni, ...usuarioPayload } });
      }

      if (entry.flagAdherenteExcel) {
        nuevoDocs.forEach((snapshot) => addOperation({ type: "update", ref: snapshot.ref, data: { adherente: true } }));
      }

      if (entry.estadoParsed.kind === "set") {
        usuariosDocs.forEach((snapshot) => addOperation({ type: "update", ref: snapshot.ref, data: { activo: entry.estadoParsed.value } }));
        if (newUsuarioRef) addOperation({ type: "set", ref: newUsuarioRef, data: { activo: entry.estadoParsed.value } });
        nuevoDocs.forEach((snapshot) => addOperation({ type: "update", ref: snapshot.ref, data: { activo: entry.estadoParsed.value } }));
      }

      const stateMessage = entry.estadoParsed.kind === "invalid"
        ? " Estado inválido: se conservó el estado existente."
        : entry.estadoParsed.kind === "empty"
          ? " Estado vacío: se conservó el estado existente."
          : "";
      groups.push({
        id: entry.dni,
        row: entry,
        operations: Array.from(operationsByPath.values()),
        stateMessage,
      });
    });

    setImportStage("Escribiendo lotes…");
    const report = await commitOperationGroupsInBatches(groups, {
      onProgress: ({ completedBatches, totalBatches }) => {
        setImportPercent(totalBatches ? Math.round((completedBatches / totalBatches) * 100) : 100);
      },
    });
    const confirmedIds = new Set(report.confirmed.map((group) => group.id));
    const failedIds = new Set(report.failed.map((group) => group.id));
    const pendingIds = new Set(report.pending.map((group) => group.id));
    groups.forEach((group) => {
      const base = group.row;
      const result = confirmedIds.has(group.id)
        ? (adherentesByDni.has(group.id) ? `Actualizado (${adherentesByDni.get(group.id).length})` : "Insertado")
        : failedIds.has(group.id)
          ? "Falló el lote"
          : pendingIds.has(group.id)
            ? "Pendiente"
            : "No procesado";
      resumen.push({ apellido: base.apellido, nombre: base.nombre, dni: base.dni, accion: `${result}${group.stateMessage}` });
    });

    setImportStage("Finalizando…");
    setImportPercent(100);

    setSummaryCounts({ inserted, updated, skipped, batches: report.batches, operations: report.operations, failed: report.failed.length, pending: report.pending.length });
    setSummaryRows(resumen);
    setSummaryVisible(true);

    toast.current?.show({
      severity: report.ok ? "info" : "warn",
      summary: report.ok ? "Importación finalizada" : "Importación parcial",
      detail: `Actualizados: ${updated} • Insertados: ${inserted} • Omitidos: ${skipped} • Fallidos: ${report.failed.length} • Pendientes: ${report.pending.length}`,
      life: 6000,
    });
  };

  const handleClickUpdateStates = () => updateStatesFileInputRef.current?.click();

  const createStateUpdatePreview = async (file) => {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws) throw new Error("Hoja vacía");

    const parsed = parseStateUpdateSheet(XLSX.utils.sheet_to_json(ws, { header: 1 }));
    if (!parsed.totalRows) throw new Error("Sin registros para actualizar");

    setImportStage("Validando estados sin escribir en Firebase…");
    const resolution = await resolveAdherentStates(parsed.uniqueEntries, {
      previousByDni: lastConfirmedByDniRef.current,
      onProgress: setStateQueryProgress,
    });
    const plan = buildStateUpdatePlan(parsed.uniqueEntries, resolution);
    const records = parsed.uniqueEntries.map((entry) => ({
      ...entry,
      current: resolution.statesByDni.get(entry.dni) || { status: "unknown", value: null },
    }));

    return {
      fileName: file.name,
      parsed,
      resolution,
      plan,
      records,
      canConfirm: !parsed.duplicateDni.length &&
        !plan.conflicts.length &&
        !plan.errors.length &&
        parsed.uniqueEntries.length > 0,
    };
  };

  const handleUpdateStatesFileChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setStateUpdateReport(null);
      setStateUpdatePreview(null);
      const preview = await createStateUpdatePreview(file);
      setStateUpdatePreview(preview);
      setStateUpdatePreviewVisible(true);
    } catch (error) {
      console.error("Actualizar estados (vista previa):", error);
      toast.current?.show({
        severity: "error",
        summary: "No se pudo validar el archivo",
        detail: error.message || "El archivo no pudo ser leído.",
        life: 6000,
      });
    } finally {
      event.target.value = "";
    }
  };

  const downloadStateValidationReport = () => {
    if (!stateUpdatePreview) return;
    const { parsed, plan, records } = stateUpdatePreview;
    const data = [
      ...records.map((record) => ({
        DNI: record.dni,
        "Fila Excel": record.rowNumber,
        "Estado solicitado": record.requestedLabel,
        "Estado actual": record.current.status === "enabled"
          ? "Habilitado"
          : record.current.status === "disabled"
            ? "No habilitado"
            : record.current.status === "error"
              ? "Error de consulta"
              : record.current.status === "conflict"
                ? "Conflicto"
                : "Sin estado",
        Resultado: plan.changes.some((item) => item.dni === record.dni)
          ? "Cambiaría de estado"
          : plan.already.some((item) => item.dni === record.dni)
            ? "Ya tiene el estado solicitado"
            : plan.notFound.some((item) => item.dni === record.dni)
              ? "No encontrado"
              : plan.conflicts.some((item) => item.dni === record.dni)
                ? "Conflicto"
                : plan.errors.some((item) => item.dni === record.dni)
                  ? "Error de consulta"
                  : "Revisar",
      })),
      ...parsed.invalidDni.map((item) => ({
        DNI: item.rawDni,
        "Fila Excel": item.rowNumber,
        "Estado solicitado": "",
        "Estado actual": "",
        Resultado: `DNI inválido (${item.reason})`,
      })),
      ...parsed.invalidState.map((item) => ({
        DNI: item.dni,
        "Fila Excel": item.rowNumber,
        "Estado solicitado": item.rawState,
        "Estado actual": "",
        Resultado: "Estado inválido",
      })),
      ...parsed.emptyState.map((item) => ({
        DNI: item.dni,
        "Fila Excel": item.rowNumber,
        "Estado solicitado": "",
        "Estado actual": "",
        Resultado: "Estado vacío: no modifica",
      })),
      ...parsed.duplicateDni.map((item) => ({
        DNI: item.dni,
        "Fila Excel": item.entries.map((entry) => entry.rowNumber).join(", "),
        "Estado solicitado": item.entries.map((entry) => entry.requestedLabel).join(" / "),
        "Estado actual": "",
        Resultado: "DNI duplicado: no modifica",
      })),
    ];
    exportFromJSON({ data, fileName: "informe-validacion-estados", exportType: "xls" });
  };

  const executeStateUpdate = async () => {
    if (!stateUpdatePreview || !stateUpdatePreview.canConfirm || stateUpdating) return;
    setStateUpdating(true);
    try {
      const { parsed } = stateUpdatePreview;
      const freshResolution = await resolveAdherentStates(parsed.uniqueEntries, {
        previousByDni: lastConfirmedByDniRef.current,
        onProgress: setStateQueryProgress,
      });
      const freshPlan = buildStateUpdatePlan(parsed.uniqueEntries, freshResolution);
      const previewSignature = stateUpdatePreview.plan.changes.map((item) => `${item.dni}:${item.requestedState}`).sort().join("|");
      const freshSignature = freshPlan.changes.map((item) => `${item.dni}:${item.requestedState}`).sort().join("|");

      if (previewSignature !== freshSignature || freshPlan.conflicts.length || freshPlan.errors.length) {
        setStateUpdatePreview((current) => current ? {
          ...current,
          resolution: freshResolution,
          plan: freshPlan,
          records: parsed.uniqueEntries.map((entry) => ({
            ...entry,
            current: freshResolution.statesByDni.get(entry.dni) || { status: "unknown", value: null },
          })),
          canConfirm: false,
        } : current);
        toast.current?.show({
          severity: "warn",
          summary: "La información cambió",
          detail: "Se volvió a validar el archivo. Revisá la vista previa antes de confirmar.",
          life: 6000,
        });
        return;
      }

      if (!freshPlan.changes.length) {
        toast.current?.show({ severity: "info", summary: "Sin cambios", detail: "No hay estados para actualizar." });
        setStateUpdatePreviewVisible(false);
        return;
      }

      setStateUpdateProgress({ completedBatches: 0, totalBatches: 0 });
      const report = await commitStateUpdatePlan(freshPlan, {
        onProgress: setStateUpdateProgress,
      });
      setStateUpdateReport(report);
      setStateUpdatePreview((current) => current ? { ...current, resolution: freshResolution, plan: freshPlan } : current);
      setStateRefreshToken((value) => value + 1);

      if (report.ok) {
        toast.current?.show({
          severity: "success",
          summary: "Estados actualizados",
          detail: `Se actualizaron ${report.confirmed.length} afiliados en ${report.batches} lote(s).`,
          life: 7000,
        });
      } else {
        toast.current?.show({
          severity: "warn",
          summary: "Actualización parcial",
          detail: `Confirmados: ${report.confirmed.length}. Fallidos: ${report.failed.length}. Pendientes: ${report.pending.length}.`,
          life: 8000,
        });
      }
    } catch (error) {
      console.error("Actualizar estados:", error);
      toast.current?.show({ severity: "error", summary: "Error de actualización", detail: error.message || "No se pudo completar la operación.", life: 7000 });
    } finally {
      setStateUpdating(false);
    }
  };

  const uniqueAdherentRowsByDni = (baseRows) => {
    const byDni = new Map();
    baseRows.forEach((row) => {
      const dni = normalizeDni(row.dni);
      if (dni && !byDni.has(dni)) byDni.set(dni, row);
    });
    return Array.from(byDni.values());
  };

  const createBulkDisablePreview = async () => {
    // Se consulta la colección completa, sin reutilizar filtros ni la página visible.
    const snapshot = await getDocs(collection(db, ADHERENTES_COLLECTION));
    const baseRows = snapshot.docs.map((documentSnapshot) => ({
      id: documentSnapshot.id,
      ...documentSnapshot.data(),
    }));
    const uniqueRows = uniqueAdherentRowsByDni(baseRows);
    const resolution = await resolveAdherentStates(uniqueRows, {
      onProgress: setStateQueryProgress,
    });

    const stateForRow = (row) => resolution.statesByDni.get(normalizeDni(row.dni));
    const enabledRows = uniqueRows.filter((row) => {
      const state = stateForRow(row);
      return state?.status === "enabled";
    });
    const enabledEntries = enabledRows.map((row) => ({
      dni: normalizeDni(row.dni),
      requestedState: false,
    }));
    // El mismo plan que utiliza la importación de estados: no agrega filtros
    // de clasificación y actualiza todos los documentos encontrados por DNI.
    const plan = buildStateUpdatePlan(enabledEntries, resolution);
    const totalOperations = plan.changes.reduce((total, change) => total + change.documents.length, 0);
    const rowsByStatus = (status) => uniqueRows.filter((row) => stateForRow(row)?.status === status).length;

    return {
      baseRows,
      resolution,
      plan,
      stats: {
        total: uniqueRows.length,
        enabled: enabledEntries.length,
        disabled: rowsByStatus("disabled"),
        pending: plan.changes.length,
        toModify: plan.changes.length,
        operations: totalOperations,
      },
      canConfirm: enabledEntries.length > 0 && !plan.errors.length && !plan.conflicts.length,
    };
  };

  const openBulkDisableDialog = async () => {
    if (bulkDisableLoading || bulkDisableRunning) return;
    setBulkDisableVisible(true);
    setBulkDisableLoading(true);
    setBulkDisableError("");
    setBulkDisablePreview(null);
    setBulkDisableReport(null);
    setBulkDisableProgress({ completedBatches: 0, totalBatches: 0 });

    try {
      const preview = await createBulkDisablePreview();
      setBulkDisablePreview(preview);
    } catch (error) {
      console.error("Inhabilitación masiva (vista previa):", error);
      setBulkDisableError(error.message || "No se pudo consultar el estado vigente de los adherentes.");
    } finally {
      setBulkDisableLoading(false);
    }
  };

  const closeBulkDisableDialog = () => {
    if (bulkDisableLoading || bulkDisableRunning) return;
    setBulkDisableVisible(false);
  };

  const bulkDisablePlanSignature = (plan) => plan.changes
    .map((change) => `${change.dni}:${change.documents.map((snapshot) => snapshot.ref.path).sort().join(",")}`)
    .sort()
    .join("|");

  const executeBulkDisable = async () => {
    if (!bulkDisablePreview?.canConfirm || bulkDisableRunning) return;

    setBulkDisableRunning(true);
    try {
      // Revalidación inmediata para evitar operar sobre una vista desactualizada.
      const freshPreview = await createBulkDisablePreview();
      if (bulkDisablePlanSignature(freshPreview.plan) !== bulkDisablePlanSignature(bulkDisablePreview.plan)) {
        setBulkDisablePreview(freshPreview);
        toast.current?.show({
          severity: "warn",
          summary: "La información cambió",
          detail: "Se volvió a consultar Firebase. Revisá la cantidad y confirmá nuevamente.",
          life: 7000,
        });
        return;
      }

      if (!freshPreview.plan.changes.length) {
        setBulkDisablePreview(freshPreview);
        toast.current?.show({ severity: "info", summary: "Sin cambios", detail: "No hay adherentes habilitados para inhabilitar.", life: 6000 });
        return;
      }

      const totalBatches = Math.ceil(freshPreview.stats.operations / 450);
      setBulkDisableProgress({ completedBatches: 0, totalBatches });
      const report = await commitStateUpdatePlan(freshPreview.plan, {
        maxOperations: 450,
        onProgress: setBulkDisableProgress,
      });
      setBulkDisableReport(report);
      setBulkDisablePreview(freshPreview);
      setStateRefreshToken((value) => value + 1);

      if (report.ok) {
        toast.current?.show({
          severity: "success",
          summary: "Adherentes inhabilitados",
          detail: `Se actualizaron ${report.confirmed.length} adherentes en ${report.batches} lote(s).`,
          life: 7000,
        });
      } else {
        toast.current?.show({
          severity: "warn",
          summary: "Inhabilitación parcial",
          detail: `Confirmados: ${report.confirmed.length}. Fallidos: ${report.failed.length}. Pendientes: ${report.pending.length}.`,
          life: 8000,
        });
      }
    } catch (error) {
      console.error("Inhabilitación masiva:", error);
      setBulkDisableError(error.message || "No se pudo completar la operación.");
      toast.current?.show({
        severity: "error",
        summary: "Error de inhabilitación",
        detail: error.message || "No se pudo completar la operación.",
        life: 8000,
      });
    } finally {
      setBulkDisableRunning(false);
    }
  };

  // ===== CRUD (NO guardamos 'estado' en adherentes) =====
  const abrirNuevo = () => {
    setEditandoId(null);
    setForm({
      apellido: "", nombre: "", dni: "", nroAfiliacion: "",
      tituloGrado: "", descuento: "", departamento: "",
      establecimientos: "", celular: "", email: "",
      observaciones: "", adherente: true, motivo: "",
    });
    setVisibleDialog(true);
  };

  const abrirEditar = (row) => {
    setEditandoId(row.id);
    setForm({
      apellido: row.apellido || "", nombre: row.nombre || "", dni: row.dni || "",
      nroAfiliacion: row.nroAfiliacion ?? "", tituloGrado: row.tituloGrado || "",
      descuento: typeof row.descuento === "string" ? row.descuento : row.descuento ?? "",
      departamento: toCanonicalDepartamento(row.departamento || ""),
      establecimientos: row.establecimientos || row.establecimiento || "",
      celular: row.celular || "", email: row.email || "",
      observaciones: row.observaciones || "", adherente: true, motivo: row.motivo || "",
    });
    setVisibleDialog(true);
  };

  const abrirVer = (row) => { setRowVer(row); setVisibleVer(true); };

  const validar = () => {
    const faltan = [];
    if (!form.apellido.trim()) faltan.push("Apellido");
    if (!form.nombre.trim()) faltan.push("Nombre");
    if (!form.dni.trim()) faltan.push("DNI");
    if (faltan.length) {
      toast.current?.show({ severity: "warn", summary: "Datos incompletos", detail: `Faltan: ${faltan.join(", ")}` });
      return false;
    }
    return true;
  };

  const guardar = async () => {
    if (!validar()) return;
    setSaving(true);
    try {
      const payload = {
        apellido: form.apellido.trim(), nombre: form.nombre.trim(), dni: form.dni.trim(),
        nroAfiliacion: form.nroAfiliacion !== "" ? Number(form.nroAfiliacion) : null,
        tituloGrado: form.tituloGrado?.trim() || "", descuento: String(form.descuento ?? "").trim(),
        departamento: toCanonicalDepartamento(form.departamento || ""),
        establecimientos: form.establecimientos?.trim() || "",
        establecimiento: form.establecimientos?.trim() || "",
        celular: form.celular?.trim() || "", email: form.email?.trim() || "",
        observaciones: form.observaciones?.trim() || "", adherente: true, motivo: form.motivo?.trim() || "",
      };

      if (editandoId) {
        await updateDoc(doc(db, ADHERENTES_COLLECTION, editandoId), payload);
        toast.current?.show({ severity: "success", summary: "Actualizado", detail: "Registro actualizado." });
      } else {
        const qRef = query(collection(db, ADHERENTES_COLLECTION), where("dni", "==", payload.dni));
        const snap = await getDocs(qRef);
        if (!snap.empty) {
          await Promise.all(snap.docs.map((d) => updateDoc(d.ref, payload)));
          toast.current?.show({ severity: "success", summary: "Actualizado", detail: "Registro existente actualizado." });
        } else {
          await addDoc(collection(db, ADHERENTES_COLLECTION), payload);
          toast.current?.show({ severity: "success", summary: "Guardado", detail: "Registro agregado." });
        }
      }

      await upsertUsuarioByDni(payload, { mirrorCreate: true });

      setVisibleDialog(false);
    } catch (err) {
      console.error("guardar adherente:", err);
      toast.current?.show({ severity: "error", summary: "Error", detail: "No se pudo guardar." });
    } finally {
      setSaving(false);
    }
  };

  const borrar = async (row) => {
    try {
      await deleteDoc(doc(db, ADHERENTES_COLLECTION, row.id));
      toast.current?.show({ severity: "success", summary: "Eliminado", detail: "Registro borrado." });
    } catch (err) {
      console.error("borrar adherente:", err);
      toast.current?.show({ severity: "error", summary: "Error", detail: "No se pudo borrar." });
    }
  };

  // ===== Toggle Estado =====
  const toggleEstadoNuevoAfiliado = async (row) => {
    try {
      const freshResolution = await resolveAdherentStates([{ dni: row.dni }], { concurrency: 1 });
      const freshState = freshResolution.statesByDni.get(normalizeDni(row.dni));
      if (!freshState || freshState.status === "error") {
        toast.current?.show({
          severity: "warn",
          summary: "No se pudo validar",
          detail: "La consulta tuvo un error técnico. Reintentá antes de modificar el estado.",
          life: 6000,
        });
        return;
      }
      if (freshState.status === "conflict") {
        abrirEstadoDetalle({ ...row, estadoResolucion: freshState });
        return;
      }
      if (typeof freshState.value !== "boolean") {
        abrirEstablecerEstado({ ...row, estadoResolucion: freshState });
        return;
      }

      const next = !freshState.value;
      const documents = freshState.documents || [];
      if (!documents.length) {
        toast.current?.show({
          severity: "warn",
          summary: "Sin documento de destino",
          detail: "No existe un documento en nuevoAfiliado ni en usuarios.",
          life: 6000,
        });
        return;
      }

      const report = await commitStateUpdatePlan({
        changes: [{
          dni: normalizeDni(row.dni),
          requestedState: next,
          documents,
        }],
      });
      if (!report.ok || report.confirmed.length !== 1) {
        throw report.error || new Error("No se pudo confirmar la actualización.");
      }

      const dni = normalizeDni(row.dni);
      const nextState = {
        ...freshState,
        status: next ? "enabled" : "disabled",
        value: next,
        source: freshState.source,
        reason: "resolved",
        desynchronized: false,
        conflict: false,
        documents,
        foundInNuevo: freshState.foundInNuevo,
        foundInUsuarios: freshState.foundInUsuarios,
        sourceStates: Object.fromEntries(
          Object.entries(freshState.sourceStates || {}).map(([source, sourceState]) => [source, sourceState.found
            ? { ...sourceState, value: next, reason: "resolved" }
            : sourceState])
        ),
      };
      if (dni) lastConfirmedByDniRef.current.set(dni, nextState);
      setRows((prev) => prev.map((r) => (r.id === row.id
        ? { ...r, estadoResolucion: nextState }
        : r)));

      const donde = [freshState.foundInNuevo ? "nuevoAfiliado" : null, freshState.foundInUsuarios ? "usuarios" : null].filter(Boolean).join(" y ");
      toast.current?.show({ severity: "success", summary: next ? "Habilitado" : "Deshabilitado", detail: `Se ${next ? "habilitó" : "deshabilitó"} en ${donde}.` });
    } catch (err) {
      console.error("toggleEstadoNuevoAfiliado:", err);
      toast.current?.show({ severity: "error", summary: "Error", detail: "No se pudo actualizar el estado." });
    }
  };

  const abrirEstablecerEstado = (row) => {
    if (!puedeEstablecerEstado(row)) {
      abrirEstadoDetalle(row);
      return;
    }
    setManualStateRow(row);
    setManualStateValue(typeof estadoInfo(row).value === "boolean" ? estadoInfo(row).value : true);
    setManualStateCanEdit(true);
    setManualStateDialogVisible(true);
  };

  const abrirEstadoDetalle = (row) => {
    setManualStateRow(row);
    setManualStateValue(typeof estadoInfo(row).value === "boolean" ? estadoInfo(row).value : true);
    setManualStateCanEdit(false);
    setManualStateDialogVisible(true);
  };

  const guardarEstadoManual = async () => {
    const row = manualStateRow;
    if (!manualStateCanEdit || !row || typeof manualStateValue !== "boolean" || manualStateSaving) return;

    const dni = normalizeDni(row.dni);
    if (!dni) {
      toast.current?.show({ severity: "error", summary: "DNI inválido", detail: "No se puede validar el documento del adherente." });
      return;
    }

    setManualStateSaving(true);
    try {
      const freshResolution = await resolveAdherentStates([{ dni: row.dni }], { concurrency: 1 });
      const freshState = freshResolution.statesByDni.get(dni);
      if (!freshState || freshState.status === "error") {
        toast.current?.show({
          severity: "warn",
          summary: "No se pudo validar",
          detail: "La consulta tuvo un error técnico. Reintentá antes de modificar el estado.",
          life: 6000,
        });
        return;
      }

      if (freshState.status === "conflict") {
        toast.current?.show({
          severity: "warn",
          summary: "Documentos ambiguos",
          detail: "La revalidación encontró documentos duplicados. Revisá el caso antes de modificarlo.",
          life: 6000,
        });
        return;
      }

      const documents = freshState.documents || [];
      if (!documents.length) {
        toast.current?.show({
          severity: "warn",
          summary: "Sin documento de destino",
          detail: "No existe un documento inequívoco en nuevoAfiliado ni en usuarios. No se creó ningún registro.",
          life: 6000,
        });
        return;
      }

      const report = await commitStateUpdatePlan({
        changes: [{ dni, requestedState: manualStateValue, documents }],
      });
      if (!report.ok || report.confirmed.length !== 1) {
        throw report.error || new Error("No se pudo confirmar la actualización.");
      }

      const nextState = {
        ...freshState,
        status: manualStateValue ? "enabled" : "disabled",
        value: manualStateValue,
        source: freshState.source || (freshState.foundInNuevo ? "nuevoAfiliado" : "usuarios"),
        reason: "resolved",
        desynchronized: false,
        conflict: false,
        documents,
        sourceStates: Object.fromEntries(
          Object.entries(freshState.sourceStates || {}).map(([source, sourceState]) => [source, sourceState.found
            ? { ...sourceState, value: manualStateValue, reason: "resolved" }
            : sourceState])
        ),
      };
      lastConfirmedByDniRef.current.set(dni, nextState);
      setStateResolution((previous) => ({
        ...previous,
        statesByDni: new Map(previous.statesByDni).set(dni, nextState),
      }));
      setRows((prev) => prev.map((item) => item.id === row.id ? { ...item, estadoResolucion: nextState } : item));
      setManualStateDialogVisible(false);
      toast.current?.show({
        severity: "success",
        summary: manualStateValue ? "Adherente habilitado" : "Adherente bloqueado",
        detail: `Se actualizó activo en ${documents.length} documento(s) existente(s).`,
        life: 6000,
      });
    } catch (err) {
      console.error("guardarEstadoManual:", err);
      toast.current?.show({ severity: "error", summary: "Error", detail: "No se pudo establecer el estado. No se crearon documentos." });
    } finally {
      setManualStateSaving(false);
    }
  };

  const confirmarBorrado = (row) => {
    confirmDialog({
      header: "Confirmar",
      message: `¿Eliminar a ${row.apellido ?? ""} ${row.nombre ?? ""}? Esta acción no se puede deshacer.`,
      icon: "pi pi-exclamation-triangle",
      acceptLabel: "Sí, borrar",
      rejectLabel: "Cancelar",
      accept: () => borrar(row),
    });
  };

  // ===== COTIZANTE =====
  const abrirCotizante = (row) => { setCotzRow(row); setCotzObs(row?.observaciones || ""); setCotzVisible(true); };

  const runCotizante = async () => {
    if (!cotzRow) return;
    const dniKey = String(cotzRow.dni || "").trim();
    const nro = cotzRow.nroAfiliacion ?? null;

    if (!dniKey) {
      toast.current?.show({ severity: "warn", summary: "Datos insuficientes", detail: "Falta el DNI para actualizar el registro." });
      return;
    }

    setCotzSaving(true);
    try {
      const [nuevoTargets, usuariosDocs] = await Promise.all([findNuevoAfiliadoDocs(dniKey, nro), findUsuariosDocs(dniKey)]);

      if (nuevoTargets.length === 0 && usuariosDocs.length === 0) {
        toast.current?.show({ severity: "warn", summary: "No encontrado", detail: "No se encontró el DNI en “nuevoAfiliado” ni en “usuarios”.", life: 5000 });
        setCotzSaving(false);
        return;
      }

      const trimmedObs = (cotzObs ?? "").trim();
      const ops = [];
      if (nuevoTargets.length > 0) ops.push(...nuevoTargets.map((dref) => updateDoc(dref.ref, { observaciones: trimmedObs, adherente: false })));
      if (usuariosDocs.length > 0) ops.push(...usuariosDocs.map((d) => updateDoc(d.ref, { observaciones: trimmedObs, adherente: false })));
      await Promise.all(ops);

      await deleteDoc(doc(db, ADHERENTES_COLLECTION, cotzRow.id));

      const donde = [nuevoTargets.length > 0 ? "nuevoAfiliado" : null, usuariosDocs.length > 0 ? "usuarios" : null].filter(Boolean).join(" y ");
      toast.current?.show({ severity: "success", summary: "Cotizante aplicado", detail: `Se actualizó adherente = no y observaciones en ${donde}, y se eliminó el registro en Adherentes.` });

      setCotzVisible(false);
      setCotzRow(null);
      setCotzObs("");
    } catch (err) {
      console.error("runCotizante:", err);
      toast.current?.show({ severity: "error", summary: "Error", detail: "No se pudo completar la operación Cotizante." });
    } finally {
      setCotzSaving(false);
    }
  };

  // ===== UI =====
  const accionesTemplate = (row) => {
    const estado = estadoInfo(row);
    const puedeCambiarEstado = (estado.status === "enabled" || estado.status === "disabled") && !estado.desynchronized;
    const puedeEstablecer = puedeEstablecerEstado(row);
    const activo = estado.value === true;
    const stateActionLabel = estado.desynchronized
      ? "Sincronizar estados"
      : puedeCambiarEstado
      ? (activo ? "Deshabilitar" : "Habilitar")
      : puedeEstablecer
        ? "Establecer estado"
        : `Ver motivo: ${estadoReasonLabel(row)}`;
    const stateActionIcon = estado.desynchronized
      ? "pi pi-sync"
      : puedeCambiarEstado
      ? (activo ? "pi pi-ban" : "pi pi-check")
      : puedeEstablecer ? "pi pi-sliders-h" : "pi pi-exclamation-triangle";
    return (
      <div className={styles.actions}>
        <Button icon="pi pi-eye" tooltip="Ver" rounded text aria-label="Ver" onClick={() => abrirVer(row)} />
        <Button icon="pi pi-pencil" tooltip="Editar" rounded text aria-label="Editar" onClick={() => abrirEditar(row)} />
        <Button icon="pi pi-user-edit" tooltip="Cotizante (actualiza observaciones y elimina)" rounded text severity="info" aria-label="Cotizante" onClick={() => abrirCotizante(row)} />
        <Button icon={stateActionIcon} tooltip={stateActionLabel} rounded text severity={estado.desynchronized || puedeEstablecer ? "info" : puedeCambiarEstado ? (activo ? "warning" : "success") : "secondary"} aria-label={stateActionLabel} onClick={() => (estado.desynchronized || puedeEstablecer ? abrirEstablecerEstado(row) : puedeCambiarEstado ? toggleEstadoNuevoAfiliado(row) : abrirEstadoDetalle(row))} />
        <Button icon="pi pi-trash" tooltip="Eliminar" rounded text severity="danger" aria-label="Eliminar" onClick={() => confirmarBorrado(row)} />
      </div>
    );
  };

  const estadoBodyTemplate = (row) => (
    <div className={styles.stateCell}>
      <Tag value={estadoEtiqueta(row)} severity={estadoSeverity(row)} rounded />
      {estadoInfo(row).desynchronized ? (
        <Button
          icon="pi pi-exclamation-triangle"
          className={styles.stateDesyncButton}
          text
          rounded
          severity="warning"
          tooltip="Estados desincronizados; consultar detalle"
          aria-label="Consultar estados desincronizados"
          onClick={() => abrirEstadoDetalle(row)}
        />
      ) : null}
    </div>
  );

  const limpiarFiltros = () => {
    setBusqueda("");
    setDeptoSeleccionado(null);
    setDeptoAplicado(null);
    setEstadoSeleccionado(null);
    setEstadoAplicado(null);
    setFirst(0);
  };

  const aplicarFiltros = () => {
    setDeptoAplicado(deptoSeleccionado || null);
    setEstadoAplicado(estadoSeleccionado || null);
    setFirst(0);
  };

  const handleDepartamentoFiltro = (value) => {
    setDeptoSeleccionado(value);
    setDeptoAplicado(value || null);
    setFirst(0);
  };

  const handleEstadoFiltro = (value) => {
    setEstadoSeleccionado(value);
    setEstadoAplicado(value || null);
    setFirst(0);
  };

  const leftToolbar = (
    <div className={styles.toolbarLeft}>
      <Button className={`${styles.toolbarButton} ${styles.toolbarPrimaryButton}`} label="Nuevo" icon="pi pi-plus" severity="success" onClick={abrirNuevo} />
      <Button className={`${styles.toolbarButton} ${styles.toolbarSecondaryButton}`} label="Importar Excel" icon="pi pi-upload" outlined onClick={handleClickImport} />
      <Button className={`${styles.toolbarButton} ${styles.toolbarSecondaryButton}`} label="Actualizar estados" icon="pi pi-refresh" outlined onClick={handleClickUpdateStates} disabled={loading || stateUpdating} />
      <Button
        className={`${styles.toolbarButton} ${styles.toolbarDangerButton}`}
        label="Inhabilitar todos"
        icon="pi pi-lock"
        outlined
        onClick={openBulkDisableDialog}
        disabled={loading || importing || stateUpdating || bulkDisableLoading || bulkDisableRunning || (!deptoAplicado && resumenGlobal.habilitados === 0)}
        aria-label="Inhabilitar todos los adherentes habilitados"
      />
      <Button className={`${styles.toolbarButton} ${styles.toolbarSecondaryButton}`} label="Descargar Excel" icon="pi pi-download" outlined onClick={handleExportExcel} disabled={loading || dataFiltrada.length === 0} />
      <input ref={fileInputRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={handleFileChange} />
      <input ref={updateStatesFileInputRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }} onChange={handleUpdateStatesFileChange} />
    </div>
  );

  const rightToolbar = (
    <div className={styles.toolbarRight}>
      <span className={`p-input-icon-left ${styles.searchBox}`}>
        <i className="pi pi-search" />
        <InputText value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar (apellido, nombre, DNI, email, ...)" />
      </span>
      <Dropdown value={deptoSeleccionado} onChange={(e) => handleDepartamentoFiltro(e.value)} options={DEPARTAMENTOS} placeholder="Departamento" className={styles.filterItem} showClear />
      <Dropdown
        value={estadoSeleccionado}
        onChange={(e) => handleEstadoFiltro(e.value)}
        options={[
          { label: "Habilitado", value: "enabled" },
          { label: "No habilitado", value: "disabled" },
          { label: "Sin estado", value: "unknown" },
          { label: "Error de consulta", value: "error" },
          { label: "Conflicto", value: "conflict" },
        ]}
        placeholder="Estado"
        className={styles.filterItem}
        showClear
      />
      <Button className={`${styles.toolbarButton} ${styles.toolbarPrimaryButton}`} label="Aplicar filtros" icon="pi pi-filter" severity="warning" onClick={aplicarFiltros} />
      <Button className={`${styles.toolbarButton} ${styles.toolbarClearButton}`} text label="Limpiar" onClick={limpiarFiltros} />
    </div>
  );

  const columns = [
    <Column key="apellido" field="apellido" header="Apellido" sortable style={{ minWidth: 130 }} />,
    <Column key="nombre" field="nombre" header="Nombre" sortable style={{ minWidth: 150 }} />,
    <Column key="dni" field="dni" header="DNI" sortable style={{ minWidth: 95 }} />,
    <Column key="departamento" field="departamento" header="Departamento" body={(r) => toCanonicalDepartamento(r.departamento)} sortable style={{ minWidth: 140 }} />,
    <Column key="establecimientos" field="establecimientos" header="Establecimiento" body={(r)=> r.establecimientos || r.establecimiento || "—"} />,
    <Column key="celular" field="celular" header="Celular" style={{ minWidth: 110 }} />,
    <Column key="email" field="email" header="Email" style={{ minWidth: 160 }} />,
    <Column key="motivo" field="motivo" header="Motivo" style={{ minWidth: 130 }} />,
    <Column key="estado" header="Estado" body={estadoBodyTemplate} sortable style={{ minWidth: 125 }} />,
    <Column key="observaciones" field="observaciones" header="Observaciones" className={styles.observacionesCol || ""} />,
    <Column key="acciones" header="Acciones" body={accionesTemplate} exportable={false} style={{ width: 190, minWidth: 190 }} />,
  ].filter(Boolean);

  const pageSize = 10;
  const mobileRows = importing ? [] : dataFiltrada.slice(first, first + pageSize);
  const currentPage = dataFiltrada.length ? Math.floor(first / pageSize) + 1 : 0;
  const totalPages = dataFiltrada.length ? Math.ceil(dataFiltrada.length / pageSize) : 0;
  const stateUpdateSummary = stateUpdatePreview ? {
    total: stateUpdatePreview.parsed.totalRows,
    valid: stateUpdatePreview.parsed.uniqueEntries.length,
    duplicates: stateUpdatePreview.parsed.duplicateDni.length,
    invalidDni: stateUpdatePreview.parsed.invalidDni.length,
    enable: stateUpdatePreview.parsed.uniqueEntries.filter((entry) => entry.requestedState).length,
    disable: stateUpdatePreview.parsed.uniqueEntries.filter((entry) => !entry.requestedState).length,
    changes: stateUpdatePreview.plan.changes.length,
    already: stateUpdatePreview.plan.already.length,
    notFound: stateUpdatePreview.plan.notFound.length,
    conflicts: stateUpdatePreview.plan.conflicts.length,
    errors: stateUpdatePreview.plan.errors.length,
    foundNuevo: stateUpdatePreview.records.filter((record) => record.current.foundInNuevo).length,
    foundUsuarios: stateUpdatePreview.records.filter((record) => record.current.foundInUsuarios).length,
    empty: stateUpdatePreview.parsed.emptyState.length,
    invalidState: stateUpdatePreview.parsed.invalidState.length,
  } : null;
  const bulkDisableCanConfirm = Boolean(
    bulkDisablePreview?.canConfirm
      && !bulkDisableLoading
      && !bulkDisableRunning
  );

  return (
    <div className={styles.container}>
      <Toast ref={toast} />
      <ConfirmDialog />

      <div className={styles.header}>
        <h2>Afiliados Adherentes</h2>
        <p className={styles.subtitle}>
          Gestioná adherentes: crear, importar/descargar Excel, buscar y filtrar por Departamento y Estado; ver/editar, habilitar/deshabilitar o eliminar, y operar Cotizante.
        </p>
        {stateResolution.errors?.length ? (
          <div className={styles.stateWarning} role="alert">
            <span>
              No se pudieron resolver algunos estados. Los registros afectados no se marcaron como deshabilitados.
              {stateQueryProgress ? ` Consultas completadas: ${stateQueryProgress.completed}/${stateQueryProgress.total}.` : ""}
            </span>
            <Button label="Reintentar" icon="pi pi-refresh" size="small" onClick={() => setStateRefreshToken((value) => value + 1)} />
          </div>
        ) : null}
      </div>

      <button
        type="button"
        className={styles.mobileToolsToggle}
        onClick={() => setMobileToolsOpen((v) => !v)}
      >
        <i className={`pi ${mobileToolsOpen ? "pi-chevron-up" : "pi-sliders-h"}`} />
        {mobileToolsOpen ? "Ocultar filtros / acciones" : "Filtros / acciones"}
      </button>

      <div className={`${styles.toolbarPanel} ${mobileToolsOpen ? styles.toolbarPanelOpen : ""}`}>
        <div className={styles.toolbarActions}>{leftToolbar}</div>
        <div className={styles.toolbarFilters}>{rightToolbar}</div>
      </div>

      <div className={styles.quickStats}>
        <span><strong>{dataFiltrada.length}</strong> mostrando</span>
        <span><strong>{rows.length}</strong> total</span>
        <span className={styles.statOk}><strong>{resumenGlobal.habilitados}</strong> habilitados</span>
        <span className={styles.statDanger}><strong>{resumenGlobal.noHabilitados}</strong> no habilitados</span>
        <span><strong>{resumenGlobal.sinEstado}</strong> sin estado</span>
        {resumenGlobal.errores ? <span><strong>{resumenGlobal.errores}</strong> con error</span> : null}
        {resumenGlobal.conflictos ? <span><strong>{resumenGlobal.conflictos}</strong> con conflicto</span> : null}
        {resumenGlobal.desincronizados ? <span><strong>{resumenGlobal.desincronizados}</strong> desincronizados</span> : null}
      </div>
      {hayFiltrosActivos ? (
        <div className={styles.filteredStats} role="status">
          En la vista filtrada: <strong>{resumenVista.habilitados}</strong> habilitados · <strong>{resumenVista.noHabilitados}</strong> no habilitados · <strong>{resumenVista.sinEstado}</strong> sin estado · <strong>{resumenVista.conflictos}</strong> conflictos.
        </div>
      ) : null}

      <div className={styles.desktopTableWrap}>
        <DataTable value={importing ? [] : dataFiltrada} loading={loading || importing} paginator first={first} onPage={(e) => setFirst(e.first)} rows={20} rowsPerPageOptions={[10, 20, 50, 100]} stripedRows showGridlines emptyMessage={importing ? "Importando registros..." : "Sin registros"} className={styles.table} dataKey="id">
          {columns}
        </DataTable>
      </div>

      <div className={styles.mobileCards}>
        <div className={styles.mobileSummary}>
          <span>{dataFiltrada.length} adherente(s)</span>
          <span>{estadoAplicado === null ? "Todos los estados" : estadoAplicado === "enabled" ? "Habilitados" : estadoAplicado === "disabled" ? "No habilitados" : estadoAplicado === "unknown" ? "Sin estado" : estadoAplicado === "error" ? "Error de consulta" : "Conflictos"}</span>
        </div>

        {loading || importing ? (
          <div className={styles.mobileEmpty}>{importing ? "Importando registros..." : "Cargando..."}</div>
        ) : mobileRows.length === 0 ? (
          <div className={styles.mobileEmpty}>Sin registros</div>
        ) : (
          mobileRows.map((row) => {
            const estado = estadoInfo(row);
            const habilitado = estado.value === true;
            const puedeCambiarEstado = (estado.status === "enabled" || estado.status === "disabled") && !estado.desynchronized;
            const puedeEstablecer = puedeEstablecerEstado(row);
            const stateActionLabel = estado.desynchronized
              ? "Sincronizar estados"
              : puedeCambiarEstado
              ? (habilitado ? "Deshabilitar" : "Habilitar")
              : puedeEstablecer ? "Establecer estado" : `Ver motivo: ${estadoReasonLabel(row)}`;
            return (
              <article key={row.id} className={styles.adherentCard}>
                <div className={styles.cardHeader}>
                  <div>
                    <h3>{`${row.apellido || "—"}, ${row.nombre || "—"}`}</h3>
                    <p>DNI {row.dni || "—"}</p>
                  </div>
                  <Tag value={estadoEtiqueta(row)} severity={estadoSeverity(row)} rounded />
                </div>

                <div className={styles.cardBadges}>
                  <span>{afiliacionLabel(row.nroAfiliacion)}</span>
                  <span>Adherente</span>
                </div>
                {estado.desynchronized ? (
                  <div className={styles.cardStateWarning} role="status">
                    <i className="pi pi-exclamation-triangle" /> Estados desincronizados; podés consultar y sincronizar.
                  </div>
                ) : null}

                <div className={styles.cardInfoGrid}>
                  <div><strong>Departamento</strong><span>{toCanonicalDepartamento(row.departamento) || "—"}</span></div>
                  <div><strong>Establecimiento</strong><span>{row.establecimientos || row.establecimiento || "—"}</span></div>
                  <div><strong>Celular</strong><span>{row.celular || "—"}</span></div>
                  <div><strong>Email</strong><span>{row.email || "—"}</span></div>
                  <div><strong>Motivo</strong><span>{row.motivo || "—"}</span></div>
                </div>

                {row.observaciones ? (
                  <div className={styles.cardObservation}>
                    <strong>Observaciones</strong>
                    <span>{row.observaciones}</span>
                  </div>
                ) : null}

                <div className={styles.mobileCardActions}>
                  <Button label="Ver" icon="pi pi-eye" size="small" onClick={() => abrirVer(row)} />
                  <Button label="Editar" icon="pi pi-pencil" size="small" severity="warning" onClick={() => abrirEditar(row)} />
                  <Button label="Cotizante" icon="pi pi-user-edit" size="small" severity="info" onClick={() => abrirCotizante(row)} />
                  <Button label={stateActionLabel} icon={estado.desynchronized ? "pi pi-sync" : puedeCambiarEstado ? (habilitado ? "pi pi-ban" : "pi pi-check") : puedeEstablecer ? "pi pi-sliders-h" : "pi pi-info-circle"} size="small" severity={estado.desynchronized || puedeEstablecer ? "info" : puedeCambiarEstado ? (habilitado ? "warning" : "success") : "secondary"} onClick={() => (estado.desynchronized || puedeEstablecer ? abrirEstablecerEstado(row) : puedeCambiarEstado ? toggleEstadoNuevoAfiliado(row) : abrirEstadoDetalle(row))} />
                  <Button label="Eliminar" icon="pi pi-trash" size="small" severity="danger" onClick={() => confirmarBorrado(row)} />
                </div>
              </article>
            );
          })
        )}

        {dataFiltrada.length > pageSize ? (
          <div className={styles.mobilePager}>
            <Button label="Anterior" icon="pi pi-chevron-left" outlined disabled={first === 0} onClick={() => setFirst(Math.max(0, first - pageSize))} />
            <span>{currentPage} de {totalPages}</span>
            <Button label="Siguiente" icon="pi pi-chevron-right" iconPos="right" outlined disabled={first + pageSize >= dataFiltrada.length} onClick={() => setFirst(first + pageSize)} />
          </div>
        ) : null}
      </div>

      {/* Modal Ver */}
      <Dialog header="Detalle de Adherente" visible={visibleVer} style={{ width: "min(640px, 94vw)" }} modal onHide={() => setVisibleVer(false)}>
        <div className={styles.viewGrid}>
          <div><strong>Apellido y Nombre:</strong> {rowVer ? `${rowVer.apellido || "—"}, ${rowVer?.nombre || "—"}` : "—"}</div>
          <div><strong>DNI:</strong> {rowVer?.dni || "—"}</div>
          <div><strong>Afiliación:</strong> {afiliacionLabel(rowVer?.nroAfiliacion)}</div>
          <div><strong>Título de grado:</strong> {rowVer?.tituloGrado || "—"}</div>
          <div><strong>Descuento:</strong> {toSiNo(rowVer?.descuento)}</div>
          <div><strong>Departamento:</strong> {toCanonicalDepartamento(rowVer?.departamento) || "—"}</div>
          <div><strong>Establecimiento:</strong> {rowVer?.establecimientos || rowVer?.establecimiento || "—"}</div>
          <div><strong>Celular:</strong> {rowVer?.celular || "—"}</div>
          <div><strong>Email:</strong> {rowVer?.email || "—"}</div>
          <div><strong>Motivo:</strong> {rowVer?.motivo || "—"}</div>
          <div className={styles.viewRowFull}><strong>Observaciones:</strong><div>{rowVer?.observaciones || "—"}</div></div>
          <div><strong>Adherente:</strong> Sí</div>
          <div><strong>Estado:</strong> <Tag value={estadoEtiqueta(rowVer)} severity={estadoSeverity(rowVer)} /></div>
        </div>
      </Dialog>

      {/* Modal para consultar o sincronizar el estado de un documento existente */}
      <Dialog
        header={manualStateCanEdit ? "Establecer estado del adherente" : "Detalle de estado del adherente"}
        visible={manualStateDialogVisible}
        style={{ width: "min(520px, 94vw)" }}
        modal
        onHide={() => !manualStateSaving && setManualStateDialogVisible(false)}
        footer={(
          <div className="flex gap-2 justify-content-end">
            <Button label="Cancelar" icon="pi pi-times" text onClick={() => setManualStateDialogVisible(false)} disabled={manualStateSaving} />
            {manualStateCanEdit ? (
              <Button label="Confirmar estado" icon="pi pi-check" severity="success" onClick={guardarEstadoManual} loading={manualStateSaving} disabled={typeof manualStateValue !== "boolean"} />
            ) : null}
          </div>
        )}
      >
        {manualStateRow ? (
          <div className={styles.manualStateDialog}>
            <p><strong>Afiliado:</strong> {manualStateRow.apellido || "—"}, {manualStateRow.nombre || "—"}</p>
            <p><strong>DNI:</strong> {manualStateRow.dni || "—"} <span className={styles.manualStateNormalized}>(normalizado: {normalizeDni(manualStateRow.dni) || "inválido"})</span></p>
            <div className={styles.manualStateSources}>
              <p><strong>nuevoAfiliado:</strong> {estadoFuenteLabel(estadoInfo(manualStateRow).sourceStates?.nuevoAfiliado)}</p>
              <p><strong>usuarios:</strong> {estadoFuenteLabel(estadoInfo(manualStateRow).sourceStates?.usuarios)}</p>
            </div>
            <p className={styles.manualStateNotice}>
              {manualStateCanEdit
                ? (estadoDesincronizadoLabel(manualStateRow) || "El documento de destino existe, pero no tiene un estado resoluble.")
                : (estadoReasonLabel(manualStateRow) + ". No se realizó ninguna modificación.")}
            </p>
            {manualStateCanEdit ? (
              <>
                <div className={styles.manualStateOptions} role="radiogroup" aria-label="Estado a establecer">
                  <label htmlFor="manual-state-enabled">
                    <input id="manual-state-enabled" type="radio" name="manual-adherente-state" checked={manualStateValue === true} onChange={() => setManualStateValue(true)} />
                    <span>Habilitado</span>
                  </label>
                  <label htmlFor="manual-state-disabled">
                    <input id="manual-state-disabled" type="radio" name="manual-adherente-state" checked={manualStateValue === false} onChange={() => setManualStateValue(false)} />
                    <span>No habilitado</span>
                  </label>
                </div>
                <p className={styles.manualStateWarning}>Se actualizará únicamente el campo <strong>activo</strong> en los documentos existentes. No se crearán documentos ni cuentas nuevas.</p>
              </>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      {/* Modal alta/edición */}
      <Dialog header={editandoId ? "Editar adherente" : "Nuevo adherente"} visible={visibleDialog} style={{ width: "min(760px, 94vw)" }} modal onHide={() => setVisibleDialog(false)}>
        <div className={styles.formGrid}>
          <div className={styles.formRow}><label>Apellido</label><InputText autoFocus value={form.apellido} onChange={(e) => setForm((f) => ({ ...f, apellido: e.target.value }))} /></div>
          <div className={styles.formRow}><label>Nombre</label><InputText value={form.nombre} onChange={(e) => setForm((f) => ({ ...f, nombre: e.target.value }))} /></div>
          <div className={styles.formRow}><label>DNI</label><InputText value={form.dni} onChange={(e) => setForm((f) => ({ ...f, dni: e.target.value }))} inputMode="numeric" pattern="\d*" /></div>
          <div className={styles.formRow}><label>N° de afiliación</label><InputText value={form.nroAfiliacion} onChange={(e) => setForm((f) => ({ ...f, nroAfiliacion: e.target.value }))} inputMode="numeric" pattern="\d*" /></div>
          <div className={styles.formRow}><label>Título de grado (nombre de la carrera)</label><InputText value={form.tituloGrado} onChange={(e) => setForm((f) => ({ ...f, tituloGrado: e.target.value }))} /></div>
          <div className={styles.formRow}><label>Descuento</label><InputText value={form.descuento} onChange={(e) => setForm((f) => ({ ...f, descuento: e.target.value }))} placeholder="si / no" /></div>
          <div className={styles.formRow}><label>Departamento</label><Dropdown value={form.departamento} onChange={(e) => setForm((f) => ({ ...f, departamento: e.value }))} options={DEPARTAMENTOS} placeholder="Selecciona" showClear /></div>
          <div className={styles.formRow}><label>Establecimiento</label><InputText value={form.establecimientos} onChange={(e) => setForm((f) => ({ ...f, establecimientos: e.target.value }))} /></div>
          <div className={styles.formRow}><label>Celular</label><InputText value={form.celular} onChange={(e) => setForm((f) => ({ ...f, celular: e.target.value }))} inputMode="tel" /></div>
          <div className={styles.formRow}><label>Email</label><InputText type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} /></div>
          <div className={styles.formRowFull}><label>Motivo</label><InputText value={form.motivo} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} placeholder="Ej.: Cambio de plan, solicitud especial, etc." /></div>
          <div className={styles.formRowFull}><label>Observaciones</label><InputTextarea autoResize rows={3} value={form.observaciones} onChange={(e) => setForm((f) => ({ ...f, observaciones: e.target.value }))} /></div>
        </div>
        <div className={styles.dialogActions}>
          <Button label="Guardar" icon="pi pi-check" severity="success" onClick={guardar} loading={saving} />
          <Button label="Cancelar" icon="pi pi-times" severity="danger" onClick={() => setVisibleDialog(false)} disabled={saving} />
        </div>
      </Dialog>

      {/* Modal Cotizante */}
      <Dialog
        header="Cotizante — Actualizar observaciones y eliminar"
        visible={cotzVisible}
        style={{ width: 680 }}
        modal
        onHide={() => setCotzVisible(false)}
        footer={
          <div className="flex gap-2 justify-content-end">
            <Button
              label="Cancelar"
              text
              onClick={() => setCotzVisible(false)}
              disabled={cotzSaving}
            />
            <Button
              label="Aplicar y eliminar"
              icon="pi pi-check"
              severity="warning"
              onClick={runCotizante}
              loading={cotzSaving}
              disabled={!cotzRow}
            />
          </div>
        }
      >
        <div className={styles.formGrid}>
          <div className={styles.formRow}>
            <label>Apellido y Nombre</label>
            <InputText
              value={cotzRow ? `${cotzRow.apellido || ""}, ${cotzRow.nombre || ""}` : ""}
              readOnly
            />
          </div>
          <div className={styles.formRow}>
            <label>DNI</label>
            <InputText value={cotzRow?.dni || ""} readOnly />
          </div>
          <div className={styles.formRow}>
            <label>N° de afiliación</label>
            <InputText value={cotzRow?.nroAfiliacion ?? ""} readOnly />
          </div>
          <div className={styles.formRowFull}>
            <label>Observaciones (se guardará en “nuevoAfiliado” y/o “usuarios”)</label>
            <InputTextarea
              autoResize
              rows={4}
              value={cotzObs}
              onChange={(e) => setCotzObs(e.target.value)}
              placeholder="Escribí el motivo o detalle…"
            />
          </div>
        </div>
      </Dialog>

      {/* Vista previa de Actualizar estados: solo lectura hasta confirmar */}
      <Dialog
        header="Vista previa — Actualizar estados"
        visible={stateUpdatePreviewVisible}
        style={{ width: "min(1120px, 96vw)" }}
        className={styles.stateUpdateDialog}
        contentClassName={styles.stateUpdateDialogContent}
        modal
        closable={!stateUpdating}
        onHide={() => !stateUpdating && setStateUpdatePreviewVisible(false)}
        footer={(
          <div className={styles.stateUpdateFooter}>
            <Button className={styles.stateUpdateDownload} label="Descargar informe de validación" icon="pi pi-download" outlined onClick={downloadStateValidationReport} disabled={!stateUpdatePreview} />
            <div className={styles.stateUpdateFooterActions}>
              <Button label="Cancelar" icon="pi pi-times" onClick={() => setStateUpdatePreviewVisible(false)} disabled={stateUpdating} />
              <Button label="Confirmar actualización" icon="pi pi-check" severity="warning" onClick={executeStateUpdate} loading={stateUpdating} disabled={!stateUpdatePreview?.canConfirm || stateUpdating} />
            </div>
          </div>
        )}
      >
        {stateUpdatePreview && stateUpdateSummary ? (
          <>
            <p className={styles.stateUpdateFile}><strong>Archivo:</strong> {stateUpdatePreview.fileName}</p>
            <div className={styles.statePreviewGrid}>
              <span><strong>{stateUpdateSummary.total}</strong><small>Registros</small></span>
              <span><strong>{stateUpdateSummary.valid}</strong><small>DNI válidos</small></span>
              <span><strong>{stateUpdateSummary.enable}</strong><small>Habilitaciones</small></span>
              <span><strong>{stateUpdateSummary.disable}</strong><small>Deshabilitaciones</small></span>
              <span><strong>{stateUpdateSummary.changes}</strong><small>Cambiarían de estado</small></span>
              <span><strong>{stateUpdateSummary.already}</strong><small>Sin cambios</small></span>
              <span><strong>{stateUpdateSummary.notFound}</strong><small>No encontrados</small></span>
              <span><strong>{stateUpdateSummary.conflicts}</strong><small>Conflictos</small></span>
            </div>
            <div className={styles.statePreviewDetails}>
              <span>Encontrados: <strong>{stateUpdateSummary.foundNuevo}</strong> en nuevoAfiliado y <strong>{stateUpdateSummary.foundUsuarios}</strong> en usuarios.</span>
              <span>Revisión: <strong>{stateUpdateSummary.duplicates}</strong> duplicados · <strong>{stateUpdateSummary.invalidDni}</strong> DNI inválidos · <strong>{stateUpdateSummary.empty}</strong> vacíos · <strong>{stateUpdateSummary.invalidState}</strong> inválidos · <strong>{stateUpdateSummary.errors}</strong> errores.</span>
            </div>
            {stateUpdatePreview.parsed.invalidDni.length || stateUpdatePreview.parsed.invalidState.length || stateUpdatePreview.parsed.emptyState.length ? (
              <div className={styles.stateWarning} role="status">
                Los registros con DNI inválido, estado inválido o estado vacío se informan en el informe y no modificarán Firebase. Los registros válidos podrán continuar.
              </div>
            ) : null}
            {!stateUpdatePreview.canConfirm ? (
              <div className={styles.stateWarning} role="alert">
                La actualización está bloqueada porque existen DNI duplicados, conflictos o errores de consulta. Descargá el informe, corregí el archivo y volvé a validarlo.
              </div>
            ) : null}
            {stateUpdating && stateUpdateProgress.totalBatches ? (
              <div className={styles.stateUpdateProgress}>
                <ProgressBar value={Math.round((stateUpdateProgress.completedBatches / stateUpdateProgress.totalBatches) * 100)} />
                <span>Lote {stateUpdateProgress.completedBatches} de {stateUpdateProgress.totalBatches}</span>
              </div>
            ) : null}
            <div className={styles.stateUpdateTableWrap}>
              <DataTable value={stateUpdatePreview.records} rows={10} paginator showGridlines stripedRows emptyMessage="Sin registros válidos">
                <Column field="rowNumber" header="Fila" />
                <Column field="dni" header="DNI" />
                <Column field="requestedLabel" header="Estado solicitado" />
                <Column header="Estado actual" body={(record) => record.current.status === "enabled" ? "Habilitado" : record.current.status === "disabled" ? "No habilitado" : record.current.status === "error" ? "Error de consulta" : record.current.status === "conflict" ? "Conflicto" : "Sin estado"} />
                <Column header="Resultado" body={(record) => stateUpdatePreview.plan.changes.some((item) => item.dni === record.dni) ? "Cambiaría de estado" : stateUpdatePreview.plan.already.some((item) => item.dni === record.dni) ? "Sin cambios" : stateUpdatePreview.plan.notFound.some((item) => item.dni === record.dni) ? "No encontrado" : "Revisar"} />
              </DataTable>
            </div>
            {stateUpdateReport ? (
              <p className={styles.stateUpdateReport}>
                Confirmados: {stateUpdateReport.confirmed.length}. Fallidos: {stateUpdateReport.failed.length}. Pendientes: {stateUpdateReport.pending.length}.
              </p>
            ) : null}
          </>
        ) : <p>Validando archivo…</p>}
      </Dialog>

      {/* Inhabilitación masiva: consulta y confirmación independiente de filtros */}
      <Dialog
        header="Inhabilitar todos los adherentes"
        visible={bulkDisableVisible}
        style={{ width: "min(640px, 94vw)" }}
        contentClassName={styles.bulkDisableDialogContent}
        modal
        closable={!bulkDisableLoading && !bulkDisableRunning}
        onHide={closeBulkDisableDialog}
        footer={bulkDisableReport ? (
          <div className={styles.bulkDisableFooterActions}>
            <Button label="Cerrar" icon="pi pi-times" onClick={closeBulkDisableDialog} />
          </div>
        ) : (
          <div className={styles.bulkDisableFooterActions}>
            <Button label="Cancelar" icon="pi pi-times" text onClick={closeBulkDisableDialog} disabled={bulkDisableLoading || bulkDisableRunning} />
            <Button
              label="Confirmar"
              icon="pi pi-lock"
              severity="danger"
              onClick={executeBulkDisable}
              loading={bulkDisableRunning}
              disabled={!bulkDisableCanConfirm}
            />
          </div>
        )}
      >
        {bulkDisableLoading ? (
          <div className={styles.bulkDisableLoading} role="status">
            <i className="pi pi-spin pi-spinner" />
            <span>Consultando los estados vigentes de todos los adherentes…</span>
          </div>
        ) : bulkDisableError ? (
          <div className={styles.bulkDisableError} role="alert">
            <i className="pi pi-exclamation-triangle" />
            <span>{bulkDisableError}</span>
          </div>
        ) : bulkDisablePreview ? (
          <div className={styles.bulkDisableContent}>
            <p className={styles.bulkDisableIntro}>
              Se consultaron todos los registros de <strong>adherentes</strong>, sin importar los filtros ni la paginación.
              Sólo se actualizará el campo <strong>activo</strong> de los adherentes que actualmente están habilitados.
            </p>

            <div className={styles.bulkDisableStats}>
              <div><strong>{bulkDisablePreview.stats.total}</strong><span>Total de adherentes</span></div>
              <div><strong>{bulkDisablePreview.stats.enabled}</strong><span>Habilitados</span></div>
              <div><strong>{bulkDisablePreview.stats.disabled}</strong><span>No habilitados</span></div>
              <div><strong>{bulkDisablePreview.stats.pending}</strong><span>Pendientes de inhabilitar</span></div>
            </div>

            {bulkDisablePreview.plan.errors.length || bulkDisablePreview.plan.conflicts.length ? (
              <div className={styles.bulkDisableWarning} role="status">
                <i className="pi pi-info-circle" />
                <span>
                  La confirmación está bloqueada por errores o conflictos de consulta, igual que en la importación de estados.
                </span>
              </div>
            ) : null}

            {!bulkDisablePreview.stats.pending ? (
              <div className={styles.bulkDisableEmpty} role="status">
                No hay adherentes habilitados para inhabilitar.
              </div>
            ) : null}

            {bulkDisableRunning ? (
              <div className={styles.bulkDisableProgress} role="status">
                {bulkDisableProgress.totalBatches ? (
                  <>
                    <ProgressBar value={Math.round((bulkDisableProgress.completedBatches / bulkDisableProgress.totalBatches) * 100)} />
                    <span>Lote {bulkDisableProgress.completedBatches} de {bulkDisableProgress.totalBatches}</span>
                  </>
                ) : (
                  <>
                    <ProgressBar mode="indeterminate" />
                    <span>Preparando la escritura segura…</span>
                  </>
                )}
              </div>
            ) : null}

            {bulkDisableReport ? (
              <div className={styles.bulkDisableReport} role="status">
                <strong>{bulkDisableReport.ok ? "Operación finalizada" : "Operación parcial"}</strong>
                <span>Confirmados: {bulkDisableReport.confirmed.length}</span>
                <span>Fallidos: {bulkDisableReport.failed.length}</span>
                <span>Pendientes: {bulkDisableReport.pending.length}</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      {/* 📋 Resumen de importación (NO autocierra) */}
      <Dialog header="Resultado de la importación" visible={summaryVisible} modal closable={false} style={{ width: 900 }}
        footer={<div className="flex justify-content-end gap-2">
          <Button label="Cerrar" icon="pi pi-times" onClick={() => setSummaryVisible(false)} />
        </div>}
      >
        <p>
          <strong>Actualizados:</strong> {summaryCounts.updated} • <strong>Insertados:</strong> {summaryCounts.inserted} • <strong>Omitidos:</strong> {summaryCounts.skipped}
          {summaryCounts.batches !== undefined ? <> • <strong>Lotes:</strong> {summaryCounts.batches} • <strong>Operaciones:</strong> {summaryCounts.operations}</> : null}
          {summaryCounts.failed ? <> • <strong>Fallidos:</strong> {summaryCounts.failed}</> : null}
          {summaryCounts.pending ? <> • <strong>Pendientes:</strong> {summaryCounts.pending}</> : null}
        </p>
        <DataTable value={summaryRows} rows={10} paginator showGridlines stripedRows>
          <Column field="apellido" header="Apellido" />
          <Column field="nombre" header="Nombre" />
          <Column field="dni" header="DNI" />
          <Column field="accion" header="Acción" />
        </DataTable>
      </Dialog>

      {/* ⏳ Modal Importando (con barra de progreso) */}
      <Dialog
        header="Importando Excel"
        visible={importing}
        style={{ width: 460 }}
        modal
        closable={false}
        aria-modal="true"
        aria-busy="true"
      >
        <div className={styles.center} style={{ paddingTop: 6, paddingBottom: 6 }}>
          <div style={{ marginBottom: 8, fontWeight: 600 }}>{importStage}</div>
          <ProgressBar value={importPercent} style={{ width: 380, maxWidth: "80vw" }} />
          <div style={{ marginTop: 10, fontSize: 13, opacity: 0.85 }}>
            {importPercent}% completado
          </div>
          <div style={{ marginTop: 6, fontSize: 12, color: "#6b7280", textAlign: "center" }}>
            La interfaz permanecerá bloqueada hasta finalizar.
          </div>
        </div>
      </Dialog>
    </div>
  );
}
