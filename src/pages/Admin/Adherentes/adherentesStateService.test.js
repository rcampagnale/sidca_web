jest.mock("../../../firebase/firebase-config", () => ({ db: {} }));

jest.mock("firebase/firestore", () => ({
  collection: jest.fn((db, name) => ({ db, name })),
  getDocs: jest.fn(),
  query: jest.fn((collectionRef, whereClause) => ({
    collectionName: collectionRef.name,
    whereClause,
  })),
  where: jest.fn((field, operator, values) => ({ field, operator, values })),
  writeBatch: jest.fn(),
}));

import { collection as mockCollection, getDocs, query as mockQuery, where as mockWhere, writeBatch } from "firebase/firestore";

const mockGetDocs = getDocs;
const mockWriteBatch = writeBatch;

import {
  buildStateUpdatePlan,
  commitOperationGroupsInBatches,
  commitStateUpdatePlan,
  normalizeDni,
  parseEstadoExcel,
  resolveAdherentStates,
  validateDni,
} from "./adherentesStateService";

const snapshot = (id, data, collectionName) => ({
  id,
  ref: { path: `${collectionName}/${id}` },
  data: () => data,
});

const matchingDocs = {
  nuevoAfiliado: [
    snapshot("nuevo-1", { dni: "12345678", activo: true }, "nuevoAfiliado"),
    snapshot("nuevo-conflict-a", { dni: "87654321", activo: true }, "nuevoAfiliado"),
    snapshot("nuevo-conflict-b", { dni: "87654321", activo: false }, "nuevoAfiliado"),
    snapshot("nuevo-priority", { dni: "11223344", activo: false }, "nuevoAfiliado"),
    snapshot("nuevo-missing-active", { dni: "22334455" }, "nuevoAfiliado"),
    snapshot("nuevo-invalid-active", { dni: "33445566", activo: "true" }, "nuevoAfiliado"),
    snapshot("nuevo-formatted-dni", { dni: "31.020. 983", activo: true }, "nuevoAfiliado"),
  ],
  usuarios: [
    snapshot("usuario-1", { dni: "12345678", activo: true }, "usuarios"),
    snapshot("usuario-priority", { dni: "11223344", activo: true }, "usuarios"),
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockCollection.mockImplementation((db, name) => ({ db, name }));
  mockWhere.mockImplementation((field, operator, values) => ({ field, operator, values }));
  mockQuery.mockImplementation((collectionRef, whereClause) => ({
    collectionName: collectionRef?.name,
    whereClause,
  }));
  mockGetDocs.mockImplementation(async (queryObject) => {
    if (!queryObject) throw new Error("mock query missing");
    const { collectionName, whereClause } = queryObject;
    return { docs: (matchingDocs[collectionName] || []).filter((docSnap) => {
      const value = docSnap.data().dni;
      return whereClause.values.some((candidate) => candidate === value);
    }) };
  });
  mockWriteBatch.mockImplementation(() => ({
    update: jest.fn(),
    set: jest.fn(),
    commit: jest.fn().mockResolvedValue(undefined),
  }));
});

test("normaliza DNI formateado y no corrige decimales o longitudes inválidas", () => {
  expect(normalizeDni("12.345.678")).toBe("12345678");
  expect(normalizeDni("35.107.561.")).toBe("35107561");
  expect(normalizeDni("31.020. 983")).toBe("31020983");
  expect(normalizeDni("21,913,901")).toBe("21913901");
  expect(normalizeDni("12 345 678")).toBe("12345678");
  expect(normalizeDni(123456789)).toBe("123456789");
  expect(validateDni("12345678.5").valid).toBe(false);
  expect(validateDni("123").reason).toBe("invalid-length");
});

test("interpreta valores de estado con acentos y no convierte vacíos en false", () => {
  expect(parseEstadoExcel("Habilitado")).toEqual(expect.objectContaining({ kind: "set", value: true }));
  expect(parseEstadoExcel("Sí")).toEqual(expect.objectContaining({ kind: "set", value: true }));
  expect(parseEstadoExcel("si")).toEqual(expect.objectContaining({ kind: "set", value: true }));
  expect(parseEstadoExcel(1)).toEqual(expect.objectContaining({ kind: "set", value: true }));
  expect(parseEstadoExcel("No habilitado")).toEqual(expect.objectContaining({ kind: "set", value: false }));
  expect(parseEstadoExcel(false)).toEqual(expect.objectContaining({ kind: "set", value: false }));
  expect(parseEstadoExcel(" ")).toEqual(expect.objectContaining({ kind: "empty", value: null }));
  expect(parseEstadoExcel("tal vez")).toEqual(expect.objectContaining({ kind: "invalid", value: null }));
});

test("consulta también la representación original de un DNI formateado", async () => {
  const result = await resolveAdherentStates([{ dni: "31.020. 983" }]);
  expect(result.statesByDni.get("31020983")).toEqual(expect.objectContaining({
    status: "enabled",
    value: true,
    source: "nuevoAfiliado",
  }));
});

test("resuelve por DNI en grupos y conserva la prioridad de nuevoAfiliado", async () => {
  const result = await resolveAdherentStates([
    { dni: "12.345.678" },
    { dni: "87654321" },
    { dni: "11223344" },
  ]);
  // El mock conserva la forma de la query para simular Firestore sin red.
  expect(mockQuery).toHaveBeenCalled();

  expect(result.statesByDni.get("12345678")).toEqual(expect.objectContaining({
    status: "enabled",
    value: true,
    source: "nuevoAfiliado",
  }));
  expect(result.statesByDni.get("87654321")).toEqual(expect.objectContaining({
    status: "enabled",
    value: true,
    source: "nuevoAfiliado",
    sourceStates: expect.objectContaining({
      nuevoAfiliado: expect.objectContaining({ duplicateDocuments: true }),
    }),
  }));
  expect(result.statesByDni.get("11223344")).toEqual(expect.objectContaining({
    status: "disabled",
    value: false,
    source: "nuevoAfiliado",
    desynchronized: true,
    reason: "contradictory-state",
  }));
  expect(result.totalQueries).toBe(3);
});

test("un error de consulta se informa como error y nunca como deshabilitado", async () => {
  mockGetDocs.mockRejectedValue({ code: "permission-denied", message: "denegado" });
  const result = await resolveAdherentStates([{ dni: "12345678" }], { retries: 0 });
  expect(result.statesByDni.get("12345678")).toEqual(expect.objectContaining({
    status: "error",
    value: null,
  }));
});

test("distingue documentos sin activo, activo inválido y DNI sin destino", async () => {
  const result = await resolveAdherentStates([
    { dni: "22334455" },
    { dni: "33445566" },
    { dni: "44556677" },
  ]);

  expect(result.statesByDni.get("22334455")).toEqual(expect.objectContaining({
    status: "unknown",
    reason: "missing-active",
  }));
  expect(result.statesByDni.get("33445566")).toEqual(expect.objectContaining({
    status: "unknown",
    reason: "invalid-active",
  }));
  expect(result.statesByDni.get("44556677")).toEqual(expect.objectContaining({
    status: "unknown",
    reason: "not-found",
  }));

  const plan = buildStateUpdatePlan([
    { dni: "22334455", requestedState: true },
    { dni: "33445566", requestedState: false },
    { dni: "44556677", requestedState: true },
  ], result);
  expect(plan.changes).toHaveLength(2);
  expect(plan.notFound).toHaveLength(1);
});

test("el plan separa cambios, estados ya aplicados, no encontrados y conflictos", () => {
  const resolution = {
    statesByDni: new Map([
      ["12345678", { status: "disabled", value: false }],
      ["87654321", { status: "conflict", value: null }],
      ["11111111", { status: "unknown", value: null }],
    ]),
    documentsByDni: {
      nuevoAfiliado: new Map([
        ["12345678", [matchingDocs.nuevoAfiliado[0]]],
        ["87654321", matchingDocs.nuevoAfiliado.slice(1)],
      ]),
      usuarios: new Map(),
    },
  };
  const plan = buildStateUpdatePlan([
    { dni: "12345678", requestedState: true },
    { dni: "87654321", requestedState: true },
    { dni: "11111111", requestedState: false },
  ], resolution);
  expect(plan.changes).toHaveLength(1);
  expect(plan.conflicts).toHaveLength(1);
  expect(plan.notFound).toHaveLength(1);
});

test("el plan permite sincronizar un estado contradictorio cuando los documentos son inequívocos", () => {
  const resolution = {
    statesByDni: new Map([
      ["11223344", {
        status: "disabled",
        value: false,
        desynchronized: true,
      }],
    ]),
    documentsByDni: {
      nuevoAfiliado: new Map([["11223344", [snapshot("nuevo-prioridad", { dni: "11223344", activo: false }, "nuevoAfiliado")]]]),
      usuarios: new Map([["11223344", [snapshot("usuario-prioridad", { dni: "11223344", activo: true }, "usuarios")]]]),
    },
  };

  const plan = buildStateUpdatePlan([{ dni: "11223344", requestedState: false }], resolution);
  expect(plan.changes).toHaveLength(1);
  expect(plan.already).toHaveLength(0);
  expect(plan.conflicts).toHaveLength(0);
});

test("commitStateUpdatePlan usa lotes seguros y actualiza solo documentos existentes", async () => {
  const plan = {
    changes: [{
      dni: "12345678",
      requestedState: true,
      documents: [matchingDocs.nuevoAfiliado[0]],
    }],
  };
  const result = await commitStateUpdatePlan(plan);
  expect(result.ok).toBe(true);
  expect(result.operations).toBe(1);
  expect(mockWriteBatch).toHaveBeenCalledTimes(1);
});

test("commitOperationGroupsInBatches informa confirmados, fallidos y pendientes", async () => {
  const firstBatch = {
    update: jest.fn(),
    set: jest.fn(),
    commit: jest.fn().mockResolvedValue(undefined),
  };
  const secondBatch = {
    update: jest.fn(),
    set: jest.fn(),
    commit: jest.fn().mockRejectedValue(new Error("fallo simulado")),
  };
  mockWriteBatch.mockReturnValueOnce(firstBatch).mockReturnValueOnce(secondBatch);
  const groups = [
    { id: "a", operations: [{ type: "update", ref: { path: "x/a" }, data: { activo: true } }] },
    { id: "b", operations: [{ type: "update", ref: { path: "x/b" }, data: { activo: true } }] },
  ];
  const result = await commitOperationGroupsInBatches(groups, { maxOperations: 1 });
  expect(result.ok).toBe(false);
  expect(result.confirmed.map((group) => group.id)).toEqual(["a"]);
  expect(result.failed.map((group) => group.id)).toEqual(["b"]);
});

test("procesa 2.335 operaciones en lotes calculados por escrituras", async () => {
  mockWriteBatch.mockImplementation(() => ({
    update: jest.fn(),
    set: jest.fn(),
    commit: jest.fn().mockResolvedValue(undefined),
  }));
  const groups = Array.from({ length: 2335 }, (_, index) => ({
    id: String(index + 1),
    operations: [{ type: "update", ref: { path: `adherentes/${index + 1}` }, data: { activo: true } }],
  }));

  const result = await commitOperationGroupsInBatches(groups, { maxOperations: 450 });

  expect(result.ok).toBe(true);
  expect(result.operations).toBe(2335);
  expect(result.batches).toBe(6);
  expect(result.confirmed).toHaveLength(2335);
});
