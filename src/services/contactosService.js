import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";

import { db } from "../firebase/firebase-config";

export const CONTACTOS_COLLECTION = "contactos";
export const CONTACTO_TIPO_WHATSAPP = "whatsapp";

export const CONTACTOS_INICIALES = [
  { referencia: "Asesoramiento General", numero: "5493834051983", tipo: "whatsapp", orden: 1, activo: true },
  { referencia: "Departamento Jurídico", numero: "5493834397239", tipo: "whatsapp", orden: 2, activo: true },
  { referencia: "SiDCa Gestión Expediente", numero: "5493834230813", tipo: "whatsapp", orden: 3, activo: true },
  { referencia: "SiDCa Turismo", numero: "5493834283151", tipo: "whatsapp", orden: 4, activo: true },
  { referencia: "Casa del Docente", numero: "5493834250139", tipo: "whatsapp", orden: 5, activo: true },
  { referencia: "SiDCa Radio", numero: "5493834220295", tipo: "whatsapp", orden: 6, activo: true },
  { referencia: "Hotelería Interprovincial", numero: "5493835406450", tipo: "whatsapp", orden: 7, activo: true },
  { referencia: "Secretaría de Capacitación", numero: "5493834012228", tipo: "whatsapp", orden: 8, activo: true },
  { referencia: "Soporte Técnico", numero: "5493832437803", tipo: "whatsapp", orden: 9, activo: true },
  { referencia: "Afiliado Adherente", numero: "5493834539754", tipo: "whatsapp", orden: 10, activo: true },
  { referencia: "Entrega de Certificados", numero: "5493834325816", tipo: "whatsapp", orden: 11, activo: true },
];

// Se usa mientras Firestore todavía está vacío o no está disponible.
export const CONTACTOS_FALLBACK = CONTACTOS_INICIALES.map((contacto) => ({
  ...contacto,
}));

const contactosRef = () => collection(db, CONTACTOS_COLLECTION);
let cargaInicialEnCurso = null;

export const normalizarNumeroWhatsapp = (valor) =>
  String(valor ?? "").replace(/\D/g, "");

export const normalizarContacto = (data = {}) => ({
  referencia: String(data.referencia ?? "").trim(),
  numero: normalizarNumeroWhatsapp(data.numero),
  tipo: String(data.tipo ?? "").trim().toLowerCase(),
  orden: Number(data.orden),
  activo: data.activo === true,
});

export const ordenarContactos = (contactos = []) =>
  [...contactos].sort((a, b) => {
    const ordenA = Number.isFinite(Number(a.orden)) ? Number(a.orden) : Number.MAX_SAFE_INTEGER;
    const ordenB = Number.isFinite(Number(b.orden)) ? Number(b.orden) : Number.MAX_SAFE_INTEGER;

    if (ordenA !== ordenB) return ordenA - ordenB;

    return String(a.referencia ?? "").localeCompare(
      String(b.referencia ?? ""),
      "es",
      { sensitivity: "base" }
    );
  });

export const validarContacto = (data = {}) => {
  const contacto = normalizarContacto(data);
  const errores = {};

  if (!contacto.referencia) {
    errores.referencia = "La referencia es obligatoria.";
  }

  if (!contacto.numero) {
    errores.numero = "El número es obligatorio.";
  } else if (contacto.numero.length < 8) {
    errores.numero = "El número debe tener al menos 8 dígitos.";
  }

  if (contacto.tipo !== CONTACTO_TIPO_WHATSAPP) {
    errores.tipo = "El tipo de contacto no es válido.";
  }

  if (!Number.isInteger(contacto.orden) || contacto.orden < 1) {
    errores.orden = "El orden debe ser un entero positivo.";
  }

  if (typeof data.activo !== "boolean") {
    errores.activo = "El estado activo debe ser booleano.";
  }

  return errores;
};

const prepararContacto = (data) => {
  const contacto = normalizarContacto(data);
  const errores = validarContacto(data);

  if (Object.keys(errores).length > 0) {
    const error = new Error("Los datos del contacto no son válidos.");
    error.validationErrors = errores;
    throw error;
  }

  return contacto;
};

export const listarContactos = async () => {
  const snapshot = await getDocs(query(contactosRef(), orderBy("orden", "asc")));

  return ordenarContactos(
    snapshot.docs.map((item) => ({
      id: item.id,
      ...normalizarContacto(item.data()),
    }))
  );
};

export const listarContactosActivos = async () => {
  const contactos = await listarContactos();

  return contactos.filter(
    (contacto) =>
      contacto.activo && contacto.tipo === CONTACTO_TIPO_WHATSAPP
  );
};

export const crearContacto = async (data) => {
  const contacto = prepararContacto(data);
  const referencia = await addDoc(contactosRef(), {
    ...contacto,
    creadoEn: serverTimestamp(),
    actualizadoEn: serverTimestamp(),
  });

  return { id: referencia.id, ...contacto };
};

export const actualizarContacto = async (id, data) => {
  if (!id) throw new Error("Falta el identificador del contacto.");

  const contacto = prepararContacto(data);
  await updateDoc(doc(db, CONTACTOS_COLLECTION, id), {
    ...contacto,
    actualizadoEn: serverTimestamp(),
  });

  return { id, ...contacto };
};

export const eliminarContacto = async (id) => {
  if (!id) throw new Error("Falta el identificador del contacto.");
  await deleteDoc(doc(db, CONTACTOS_COLLECTION, id));
};

export const cargarContactosIniciales = async () => {
  if (cargaInicialEnCurso) return cargaInicialEnCurso;

  cargaInicialEnCurso = (async () => {
    const existentes = await getDocs(contactosRef());

    if (!existentes.empty) {
      return { insertados: 0, existentes: existentes.size };
    }

    const batch = writeBatch(db);
    CONTACTOS_INICIALES.forEach((contacto) => {
      const referencia = doc(contactosRef());
      batch.set(referencia, {
        ...contacto,
        creadoEn: serverTimestamp(),
        actualizadoEn: serverTimestamp(),
      });
    });
    await batch.commit();

    return { insertados: CONTACTOS_INICIALES.length, existentes: 0 };
  })();

  try {
    return await cargaInicialEnCurso;
  } finally {
    cargaInicialEnCurso = null;
  }
};
