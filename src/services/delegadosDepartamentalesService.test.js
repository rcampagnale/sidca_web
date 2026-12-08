jest.mock("../firebase/firebase-config", () => ({
  db: {},
  storage: {},
}));

jest.mock("firebase/firestore", () => ({
  collection: jest.fn(() => ({})),
  doc: jest.fn((...args) => ({ id: args[args.length - 1] })),
  onSnapshot: jest.fn(),
  setDoc: jest.fn(),
  deleteDoc: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("firebase/storage", () => ({
  getDownloadURL: jest.fn(),
  ref: jest.fn((storage, path) => ({ fullPath: path })),
  uploadBytes: jest.fn(),
  deleteObject: jest.fn().mockResolvedValue(undefined),
}));

import { deleteDoc } from "firebase/firestore";
import { deleteObject, ref as storageRef } from "firebase/storage";

import {
  DELEGADOS_DEPARTAMENTALES_COLLECTION,
  DEPARTAMENTOS_DELEGADOS,
  MAX_FOTO_DELEGADO_BYTES,
  normalizarDelegado,
  ordenarDelegados,
  eliminarDelegado,
  validarArchivoFotoDelegado,
  validarDelegado,
} from "./delegadosDepartamentalesService";

describe("delegados departamentales", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("usa la colección y los 16 departamentos oficiales", () => {
    expect(DELEGADOS_DEPARTAMENTALES_COLLECTION).toBe(
      "delegados_departamentales"
    );
    expect(DEPARTAMENTOS_DELEGADOS).toHaveLength(16);
    expect(DEPARTAMENTOS_DELEGADOS).toEqual([
      "Ambato",
      "Ancasti",
      "Andalgalá",
      "Antofagasta de la Sierra",
      "Belén",
      "Capayán",
      "Capital",
      "El Alto",
      "Fray Mamerto Esquiú",
      "La Paz",
      "Paclín",
      "Pomán",
      "Santa María",
      "Santa Rosa",
      "Tinogasta",
      "Valle Viejo",
    ]);
  });

  test("normaliza campos sin agregar metadatos fuera del modelo", () => {
    expect(
      normalizarDelegado({
        departamento: " Capital ",
        apellido: " Pérez ",
        nombre: " Ana ",
        cargo: "Delegada",
        whatsapp: "+54 9 383 123-4567",
        orden: "3.9",
        activo: true,
        campoExtra: "no se persiste",
      })
    ).toEqual({
      departamento: "Capital",
      apellido: "Pérez",
      nombre: "Ana",
      cargo: "Delegada",
      fotoUrl: "",
      whatsapp: "5493831234567",
      email: "",
      sede: "",
      horarioAtencion: "",
      orden: 3,
      activo: true,
    });
  });

  test("ordena por orden y luego por apellido/nombre", () => {
    const resultado = ordenarDelegados([
      { id: "3", orden: 2, apellido: "Zeta", nombre: "Beto" },
      { id: "1", orden: 1, apellido: "Zeta", nombre: "Ana" },
      { id: "2", orden: 1, apellido: "Álvarez", nombre: "Luz" },
    ]);
    expect(resultado.map(({ id }) => id)).toEqual(["2", "1", "3"]);
  });

  test("valida obligatorios y permite múltiples delegados por departamento", () => {
    const errores = validarDelegado({
      departamento: "Capital",
      apellido: "Pérez",
      nombre: "Ana",
      cargo: "Delegada",
      whatsapp: "5493831234567",
      email: "ana@sidca.org",
      orden: 0,
      activo: true,
    });
    expect(errores).toEqual({});

    expect(
      validarDelegado({
        departamento: "Departamento inexistente",
        apellido: "",
        nombre: "",
        cargo: "",
        email: "correo-invalido",
        whatsapp: "123",
        orden: -1,
        activo: true,
      })
    ).toMatchObject({
      departamento: expect.any(String),
      apellido: expect.any(String),
      nombre: expect.any(String),
      cargo: expect.any(String),
      email: expect.any(String),
      whatsapp: expect.any(String),
      orden: expect.any(String),
    });
  });

  test("acepta sólo JPG, PNG o WebP de hasta 5 MB", () => {
    expect(
      validarArchivoFotoDelegado({ type: "image/png", size: MAX_FOTO_DELEGADO_BYTES })
    ).toEqual({});
    expect(
      validarArchivoFotoDelegado({ type: "image/gif", size: 100 })
    ).toMatchObject({ foto: expect.any(String) });
    expect(
      validarArchivoFotoDelegado({ type: "image/jpeg", size: MAX_FOTO_DELEGADO_BYTES + 1 })
    ).toMatchObject({ foto: expect.stringContaining("5 MB") });
  });

  test("elimina sólo el documento y la foto de la carpeta del delegado", async () => {
    const resultado = await eliminarDelegado({
      id: "delegado-1",
      fotoUrl:
        "https://firebasestorage.googleapis.com/v0/b/sidca/o/delegados_departamentales%2Fdelegado-1%2Ffoto.jpg?alt=media",
    });

    expect(resultado.advertencia).toBe("");
    expect(deleteDoc).toHaveBeenCalledTimes(1);
    expect(deleteObject).toHaveBeenCalledTimes(1);
    expect(storageRef).toHaveBeenCalledWith(
      expect.anything(),
      "delegados_departamentales/delegado-1/foto.jpg"
    );
    expect(deleteDoc.mock.invocationCallOrder[0]).toBeLessThan(
      deleteObject.mock.invocationCallOrder[0]
    );
  });

  test("permite eliminar sin foto y no intenta borrar un recurso externo", async () => {
    await eliminarDelegado({ id: "sin-foto" });
    await eliminarDelegado({
      id: "externa",
      fotoUrl: "https://cdn.example.com/avatar.jpg",
    });

    expect(deleteDoc).toHaveBeenCalledTimes(2);
    expect(deleteObject).not.toHaveBeenCalled();
  });

  test("informa una advertencia si falla Storage después de eliminar Firestore", async () => {
    deleteObject.mockRejectedValueOnce(new Error("Storage no disponible"));

    const resultado = await eliminarDelegado({
      id: "delegado-2",
      fotoUrl:
        "https://firebasestorage.googleapis.com/v0/b/sidca/o/delegados_departamentales%2Fdelegado-2%2Ffoto.png?alt=media",
    });

    expect(deleteDoc).toHaveBeenCalledTimes(1);
    expect(resultado.advertencia).toContain("no se pudo borrar");
  });

  test("no intenta borrar Storage si falla la eliminación del documento", async () => {
    deleteDoc.mockRejectedValueOnce(new Error("Firestore no disponible"));

    await expect(
      eliminarDelegado({
        id: "delegado-3",
        fotoUrl:
          "https://firebasestorage.googleapis.com/v0/b/sidca/o/delegados_departamentales%2Fdelegado-3%2Ffoto.png?alt=media",
      })
    ).rejects.toThrow("Firestore no disponible");
    expect(deleteObject).not.toHaveBeenCalled();
  });
});
