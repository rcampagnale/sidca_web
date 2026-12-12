import {
  collection,
  getDocs,
  query,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "../../../firebase/firebase-config";

export const DNI_IN_QUERY_LIMIT = 10;
export const STATE_QUERY_CONCURRENCY = 4;
export const STATE_QUERY_RETRIES = 2;
export const FIRESTORE_SAFE_BATCH_SIZE = 450;

const TRUE_STATUS = new Set([
  "habilitado",
  "habilitada",
  "activo",
  "activa",
  "si",
  "true",
  "1",
]);

const FALSE_STATUS = new Set([
  "nohabilitado",
  "deshabilitado",
  "deshabilitada",
  "inactivo",
  "inactiva",
  "no",
  "false",
  "0",
]);

const transientCodes = new Set([
  "aborted",
  "deadline-exceeded",
  "internal",
  "resource-exhausted",
  "unavailable",
]);

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const statusText = (value) => String(value ?? "")
  .trim()
  .toLowerCase()
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[\u2013\u2014]/g, "-");

export const validateDni = (input) => {
  const raw = String(input ?? "").trim();

  if (typeof input === "number" && !Number.isSafeInteger(input)) {
    return { valid: false, value: null, raw, reason: "decimal" };
  }

  if (!raw) return { valid: false, value: null, raw, reason: "empty" };

  const separated = /^[\d\s.,-]+$/.test(raw);
  const dottedGroups = /^\d{1,2}(?:\.\d{3}){1,2}\.?$/.test(raw);
  const decimalLike = /^\d+\.\d+$/.test(raw) && !dottedGroups;
  if (!separated || decimalLike) {
    return { valid: false, value: null, raw, reason: "invalid-characters" };
  }

  const value = raw.replace(/\D/g, "");
  if (!/^\d{7,9}$/.test(value)) {
    return { valid: false, value: null, raw, reason: "invalid-length" };
  }

  return { valid: true, value, raw, reason: null };
};

export const normalizeDni = (input) => validateDni(input).value;

export const parseEstadoExcel = (input) => {
  if (typeof input === "boolean") {
    return { kind: "set", value: input, normalized: String(input) };
  }

  if (typeof input === "number") {
    if (input === 1) return { kind: "set", value: true, normalized: "1" };
    if (input === 0) return { kind: "set", value: false, normalized: "0" };
  }

  const normalized = statusText(input);
  if (!normalized) return { kind: "empty", value: null, normalized };

  const token = normalized.replace(/[\s_-]+/g, "");
  if (TRUE_STATUS.has(token)) return { kind: "set", value: true, normalized };
  if (FALSE_STATUS.has(token)) return { kind: "set", value: false, normalized };

  return { kind: "invalid", value: null, normalized };
};

export const chunkArray = (items, size) => {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
};

const unique = (items) => Array.from(new Set(items));

const firestoreFieldValue = (field) => {
  if (!field) return undefined;
  if (Object.prototype.hasOwnProperty.call(field, "stringValue")) return field.stringValue;
  if (Object.prototype.hasOwnProperty.call(field, "integerValue")) return Number(field.integerValue);
  if (Object.prototype.hasOwnProperty.call(field, "doubleValue")) return field.doubleValue;
  if (Object.prototype.hasOwnProperty.call(field, "booleanValue")) return field.booleanValue;
  return undefined;
};

const normalizedDocDni = (snapshot) => normalizeDni(snapshot?.data?.()?.dni);

const isTransient = (error) => transientCodes.has(error?.code);

const runTaskWithRetry = async (task, retries) => {
  let attempt = 0;
  while (attempt <= retries) {
    try {
      return await task.run();
    } catch (error) {
      if (!isTransient(error) || attempt >= retries) throw error;
      await sleep(150 * (2 ** attempt));
      attempt += 1;
    }
  }
  return null;
};

const runLimited = async (tasks, concurrency, retries, onProgress) => {
  const results = [];
  let nextIndex = 0;
  let completed = 0;

  const worker = async () => {
    while (nextIndex < tasks.length) {
      const index = nextIndex;
      nextIndex += 1;
      const task = tasks[index];
      try {
        results[index] = { ok: true, value: await runTaskWithRetry(task, retries) };
      } catch (error) {
        results[index] = { ok: false, error, dnis: task.dnis };
      } finally {
        completed += 1;
        onProgress?.({ completed, total: tasks.length });
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker())
  );
  return results;
};

const createQueryTasks = (collectionName, dnis, numeric = false) => {
  const values = numeric
    ? unique(dnis.map((dni) => Number(dni)).filter((dni) => Number.isSafeInteger(dni)))
    : dnis;

  return chunkArray(values, DNI_IN_QUERY_LIMIT).map((group) => ({
    collectionName,
    dnis: group.map((dni) => String(dni)),
    run: () => getDocs(query(
      collection(db, collectionName),
      where("dni", "in", group)
    )),
  }));
};

const collectQueryResults = (results, collectionName) => {
  const docs = [];
  const errors = [];
  results.forEach((result) => {
    if (result.ok) docs.push(...(result.value?.docs || []));
    else errors.push({ collectionName, dnis: result.dnis, error: result.error });
  });
  return { docs, errors };
};

export const queryDocumentsByDni = async (
  collectionName,
  dnis,
  {
    concurrency = STATE_QUERY_CONCURRENCY,
    retries = STATE_QUERY_RETRIES,
    onProgress,
    fallbackWhenNoBoolean = false,
  } = {}
) => {
  const rawDnis = unique(dnis.map((dni) => String(dni ?? "").trim()).filter(Boolean));
  const normalizedDnis = unique(rawDnis.map(normalizeDni).filter(Boolean));
  if (!normalizedDnis.length) return { docs: [], errors: [], totalQueries: 0 };

  let totalQueries = 0;
  let completedQueries = 0;
  const runPhase = async (tasks) => {
    if (!tasks.length) return { docs: [], errors: [] };
    totalQueries += tasks.length;
    const results = await runLimited(tasks, concurrency, retries, () => {
      completedQueries += 1;
      onProgress?.({ completed: completedQueries, total: totalQueries });
    });
    return collectQueryResults(results, collectionName);
  };

  // Conserva también la representación original: algunos documentos
  // históricos guardan el DNI con puntos, comas o espacios internos.
  const stringCandidates = unique([...normalizedDnis, ...rawDnis.filter((dni) => normalizeDni(dni))]);
  const stringResult = await runPhase(createQueryTasks(collectionName, stringCandidates));
  const docsByDni = groupByDni(stringResult.docs);
  const unresolvedDnis = normalizedDnis.filter((dni) => {
    const docsForDni = docsByDni.get(dni) || [];
    if (!fallbackWhenNoBoolean) return docsForDni.length === 0;
    return !docsForDni.some((snapshot) => typeof snapshot.data()?.activo === "boolean");
  });

  const numericResult = await runPhase(createQueryTasks(collectionName, unresolvedDnis, true));
  const docs = [...stringResult.docs, ...numericResult.docs];
  const errors = [...stringResult.errors, ...numericResult.errors];

  const byId = new Map();
  docs.forEach((snapshot) => byId.set(snapshot.id, snapshot));
  return {
    docs: Array.from(byId.values()),
    errors,
    totalQueries,
  };
};

const groupByDni = (docs) => {
  const result = new Map();
  docs.forEach((snapshot) => {
    const dni = normalizedDocDni(snapshot);
    if (!dni) return;
    const list = result.get(dni) || [];
    list.push(snapshot);
    result.set(dni, list);
  });
  return result;
};

const resolveSource = (docs, source) => {
  const booleanValues = docs
    .map((snapshot) => snapshot.data()?.activo)
    .filter((value) => typeof value === "boolean");
  const hasInvalidActivo = docs.some((snapshot) => {
    const data = snapshot.data?.() || {};
    return Object.prototype.hasOwnProperty.call(data, "activo") && typeof data.activo !== "boolean";
  });

  if (!booleanValues.length) {
    return {
      source,
      found: docs.length > 0,
      value: null,
      conflict: false,
      reason: docs.length === 0 ? "not-found" : hasInvalidActivo ? "invalid-active" : "missing-active",
      documents: docs,
    };
  }

  return {
    source,
    found: true,
    // Compatibilidad con el comportamiento anterior: si una colección tiene
    // más de un documento para el DNI, se conserva el primer activo booleano
    // disponible. La identidad base sigue siendo el registro de adherentes;
    // nuevoAfiliado y usuarios son los destinos de estado de la APP.
    value: booleanValues[0],
    conflict: false,
    reason: "resolved",
    duplicateDocuments: docs.length > 1,
    documents: docs,
  };
};

const stateErrorByDni = (errors) => {
  const result = new Map();
  errors.forEach(({ collectionName, dnis, error }) => {
    dnis.forEach((dni) => {
      const normalized = normalizeDni(dni);
      if (!normalized) return;
      const current = result.get(normalized) || [];
      current.push({ collectionName, error });
      result.set(normalized, current);
    });
  });
  return result;
};

export const resolveAdherentStates = async (
  rows,
  {
    concurrency = STATE_QUERY_CONCURRENCY,
    retries = STATE_QUERY_RETRIES,
    previousByDni = new Map(),
    onProgress,
  } = {}
) => {
  const sourceDnis = rows.map((row) => row?.dni);
  const normalizedDnis = unique(sourceDnis.map(normalizeDni).filter(Boolean));
  const [nuevoResult, usuariosResult] = await Promise.all([
    queryDocumentsByDni("nuevoAfiliado", sourceDnis, { concurrency, retries, onProgress, fallbackWhenNoBoolean: true }),
    queryDocumentsByDni("usuarios", sourceDnis, { concurrency, retries, onProgress, fallbackWhenNoBoolean: true }),
  ]);
  const errors = [...nuevoResult.errors, ...usuariosResult.errors];
  const errorsByDni = stateErrorByDni(errors);
  const nuevoByDni = groupByDni(nuevoResult.docs);
  const usuariosByDni = groupByDni(usuariosResult.docs);
  const statesByDni = new Map();

  normalizedDnis.forEach((dni) => {
    const nuevo = resolveSource(nuevoByDni.get(dni) || [], "nuevoAfiliado");
    const usuarios = resolveSource(usuariosByDni.get(dni) || [], "usuarios");
    const queryErrors = errorsByDni.get(dni) || [];
    const previous = previousByDni.get(dni);
    const sourceStates = { nuevoAfiliado: nuevo, usuarios };

    if (queryErrors.length) {
      statesByDni.set(dni, {
        status: "error",
        value: previous?.value ?? null,
        source: "error",
        reason: "query-error",
        foundInNuevo: nuevo.found,
        foundInUsuarios: usuarios.found,
        documents: [...nuevo.documents, ...usuarios.documents],
        errors: queryErrors,
        lastKnownValue: previous?.value ?? null,
        sourceStates,
      });
      return;
    }

    const crossCollectionConflict = (
      typeof nuevo.value === "boolean" &&
      typeof usuarios.value === "boolean" &&
      nuevo.value !== usuarios.value
    );

    if (nuevo.conflict || usuarios.conflict) {
      statesByDni.set(dni, {
        status: "conflict",
        value: null,
        source: nuevo.conflict ? "nuevoAfiliado" : "usuarios",
        reason: nuevo.conflict ? nuevo.reason : usuarios.reason,
        foundInNuevo: nuevo.found,
        foundInUsuarios: usuarios.found,
        documents: [...nuevo.documents, ...usuarios.documents],
        conflict: true,
        sourceStates,
      });
      return;
    }

    if (crossCollectionConflict) {
      // La APP fusiona usuarios primero y nuevoAfiliado después; por eso
      // nuevoAfiliado.activo es el estado efectivo cuando ambos documentos
      // pertenecen inequívocamente al mismo DNI. La diferencia se informa,
      // pero no se convierte en un conflicto de identidad.
      statesByDni.set(dni, {
        status: nuevo.value ? "enabled" : "disabled",
        value: nuevo.value,
        source: "nuevoAfiliado",
        reason: "contradictory-state",
        desynchronized: true,
        foundInNuevo: nuevo.found,
        foundInUsuarios: usuarios.found,
        documents: [...nuevo.documents, ...usuarios.documents],
        conflict: false,
        sourceStates,
      });
      return;
    }

    if (typeof nuevo.value === "boolean") {
      statesByDni.set(dni, {
        status: nuevo.value ? "enabled" : "disabled",
        value: nuevo.value,
        source: "nuevoAfiliado",
        reason: "resolved",
        foundInNuevo: nuevo.found,
        foundInUsuarios: usuarios.found,
        documents: [...nuevo.documents, ...usuarios.documents],
        sourceStates,
      });
      return;
    }

    if (typeof usuarios.value === "boolean") {
      statesByDni.set(dni, {
        status: usuarios.value ? "enabled" : "disabled",
        value: usuarios.value,
        source: "usuarios",
        reason: "resolved",
        foundInNuevo: nuevo.found,
        foundInUsuarios: usuarios.found,
        documents: [...nuevo.documents, ...usuarios.documents],
        sourceStates,
      });
      return;
    }

    statesByDni.set(dni, {
      status: "unknown",
      value: null,
      source: null,
      reason: [nuevo.reason, usuarios.reason].find((reason) => reason && reason !== "not-found") || "not-found",
      sourceReasons: { nuevoAfiliado: nuevo.reason, usuarios: usuarios.reason },
      foundInNuevo: nuevo.found,
      foundInUsuarios: usuarios.found,
      documents: [...nuevo.documents, ...usuarios.documents],
      sourceStates,
    });
  });

  return {
    statesByDni,
    documentsByDni: { nuevoAfiliado: nuevoByDni, usuarios: usuariosByDni },
    errors,
    totalQueries: nuevoResult.totalQueries + usuariosResult.totalQueries,
  };
};

const uniqueDocuments = (documents) => {
  const byPath = new Map();
  documents.forEach((snapshot) => {
    const key = snapshot?.ref?.path || snapshot?.id;
    if (key) byPath.set(key, snapshot);
  });
  return Array.from(byPath.values());
};

export const buildStateUpdatePlan = (entries, resolution) => {
  const changes = [];
  const already = [];
  const notFound = [];
  const conflicts = [];
  const errors = [];

  entries.forEach((entry) => {
    const state = resolution.statesByDni.get(entry.dni);
    const documents = uniqueDocuments([
      ...(resolution.documentsByDni.nuevoAfiliado.get(entry.dni) || []),
      ...(resolution.documentsByDni.usuarios.get(entry.dni) || []),
    ]);

    if (!state || state.status === "error") {
      errors.push({ ...entry, reason: "Error de consulta" });
      return;
    }
    if (state.status === "conflict") {
      conflicts.push({ ...entry, reason: "Conflicto entre documentos" });
      return;
    }
    if (!documents.length) {
      notFound.push({ ...entry, reason: "No encontrado" });
      return;
    }
    const mustSynchronize = Boolean(state.desynchronized) || documents.some((snapshot) => {
      const activo = snapshot.data?.()?.activo;
      return typeof activo !== "boolean";
    });
    if (state.value === entry.requestedState && !mustSynchronize) {
      already.push({ ...entry, reason: "Ya tiene el estado solicitado" });
      return;
    }

    changes.push({ ...entry, documents, previousState: state.value });
  });

  return { changes, already, notFound, conflicts, errors };
};

export const commitStateUpdatePlan = async (
  plan,
  {
    onProgress,
    maxOperations = FIRESTORE_SAFE_BATCH_SIZE,
  } = {}
) => {
  const groups = plan.changes.map((change) => ({
    change,
    documents: uniqueDocuments(change.documents),
  }));
  const batches = [];
  let current = null;
  let currentOperations = 0;

  groups.forEach((group) => {
    if (!current || currentOperations + group.documents.length > maxOperations) {
      current = { batch: writeBatch(db), groups: [], operations: 0 };
      batches.push(current);
      currentOperations = 0;
    }
    group.documents.forEach((snapshot) => {
      current.batch.update(snapshot.ref, { activo: group.change.requestedState });
    });
    current.groups.push(group);
    current.operations += group.documents.length;
    currentOperations += group.documents.length;
  });

  const confirmed = [];
  const failed = [];
  const pending = [];

  for (let index = 0; index < batches.length; index += 1) {
    const currentBatch = batches[index];
    try {
      await currentBatch.batch.commit();
      confirmed.push(...currentBatch.groups.map(({ change }) => change));
    } catch (error) {
      failed.push(...currentBatch.groups.map(({ change }) => change));
      batches.slice(index + 1).forEach((batch) => {
        pending.push(...batch.groups.map(({ change }) => change));
      });
      return {
        ok: false,
        confirmed,
        failed,
        pending,
        batches: batches.length,
        completedBatches: index,
        operations: groups.reduce((sum, group) => sum + group.documents.length, 0),
        error,
      };
    }
    onProgress?.({ completedBatches: index + 1, totalBatches: batches.length });
  }

  return {
    ok: true,
    confirmed,
    failed,
    pending,
    batches: batches.length,
    completedBatches: batches.length,
    operations: groups.reduce((sum, group) => sum + group.documents.length, 0),
  };
};

export const commitOperationGroupsInBatches = async (
  groups,
  {
    onProgress,
    maxOperations = FIRESTORE_SAFE_BATCH_SIZE,
  } = {}
) => {
  const batches = [];
  let current = null;
  let currentOperations = 0;

  groups.forEach((group) => {
    const operations = group.operations || [];
    if (!operations.length) return;
    if (!current || currentOperations + operations.length > maxOperations) {
      current = { batch: writeBatch(db), groups: [], operations: 0 };
      batches.push(current);
      currentOperations = 0;
    }
    operations.forEach((operation) => {
      if (operation.type === "set") current.batch.set(operation.ref, operation.data, operation.options || {});
      else current.batch.update(operation.ref, operation.data);
    });
    current.groups.push(group);
    current.operations += operations.length;
    currentOperations += operations.length;
  });

  const confirmed = [];
  const failed = [];
  const pending = [];

  for (let index = 0; index < batches.length; index += 1) {
    const currentBatch = batches[index];
    try {
      await currentBatch.batch.commit();
      confirmed.push(...currentBatch.groups);
    } catch (error) {
      failed.push(...currentBatch.groups);
      batches.slice(index + 1).forEach((batch) => pending.push(...batch.groups));
      return {
        ok: false,
        confirmed,
        failed,
        pending,
        batches: batches.length,
        completedBatches: index,
        operations: groups.reduce((sum, group) => sum + (group.operations?.length || 0), 0),
        error,
      };
    }
    onProgress?.({ completedBatches: index + 1, totalBatches: batches.length });
  }

  return {
    ok: true,
    confirmed,
    failed,
    pending,
    batches: batches.length,
    completedBatches: batches.length,
    operations: groups.reduce((sum, group) => sum + (group.operations?.length || 0), 0),
  };
};

export const getFieldValue = firestoreFieldValue;
