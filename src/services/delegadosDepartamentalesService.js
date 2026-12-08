import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
} from "firebase/firestore";
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytes,
} from "firebase/storage";

import { db, storage } from "../firebase/firebase-config";
import { departamentos } from "../constants/departamentos";

export const DELEGADOS_DEPARTAMENTALES_COLLECTION =
  "delegados_departamentales";
export const DEPARTAMENTOS_DELEGADOS = Object.freeze(Object.values(departamentos));
export const MAX_FOTO_DELEGADO_BYTES = 5 * 1024 * 1024;
export const TIPOS_FOTO_DELEGADO = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const coleccionDelegados = () =>
  collection(db, DELEGADOS_DEPARTAMENTALES_COLLECTION);

const texto = (valor) => String(valor ?? "").trim();

export const normalizarWhatsappDelegado = (valor) =>
  String(valor ?? "").replace(/\D/g, "");

export const normalizarDelegado = (data = {}) => ({
  departamento: texto(data.departamento),
  apellido: texto(data.apellido),
  nombre: texto(data.nombre),
  cargo: texto(data.cargo),
  fotoUrl: texto(data.fotoUrl),
  whatsapp: normalizarWhatsappDelegado(data.whatsapp),
  email: texto(data.email),
  sede: texto(data.sede),
  horarioAtencion: texto(data.horarioAtencion),
  orden: Number.isFinite(Number(data.orden)) ? Math.trunc(Number(data.orden)) : 0,
  activo: data.activo === true,
});

export const ordenarDelegados = (delegados = []) =>
  [...delegados].sort((a, b) => {
    const ordenA = Number.isInteger(Number(a.orden))
      ? Number(a.orden)
      : Number.MAX_SAFE_INTEGER;
    const ordenB = Number.isInteger(Number(b.orden))
      ? Number(b.orden)
      : Number.MAX_SAFE_INTEGER;

    if (ordenA !== ordenB) return ordenA - ordenB;

    const apellidoNombreA = `${a.apellido || ""} ${a.nombre || ""}`;
    const apellidoNombreB = `${b.apellido || ""} ${b.nombre || ""}`;
    return apellidoNombreA.localeCompare(apellidoNombreB, "es", {
      sensitivity: "base",
    });
  });

export const validarArchivoFotoDelegado = (archivo) => {
  if (!archivo) return {};
  const errores = {};
  if (!TIPOS_FOTO_DELEGADO.includes(archivo.type)) {
    errores.foto = "La fotografía debe ser JPG, PNG o WebP.";
  }
  if (archivo.size > MAX_FOTO_DELEGADO_BYTES) {
    errores.foto = "La fotografía no puede superar los 5 MB.";
  }
  return errores;
};

export const validarDelegado = (data = {}) => {
  const delegado = normalizarDelegado(data);
  const errores = {};

  if (!DEPARTAMENTOS_DELEGADOS.includes(delegado.departamento)) {
    errores.departamento = "Seleccioná un departamento válido.";
  }
  if (!delegado.apellido) errores.apellido = "El apellido es obligatorio.";
  if (!delegado.nombre) errores.nombre = "El nombre es obligatorio.";
  if (!delegado.cargo) errores.cargo = "El cargo o función es obligatorio.";

  if (
    delegado.email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(delegado.email)
  ) {
    errores.email = "Ingresá un correo electrónico válido.";
  }

  if (
    delegado.whatsapp &&
    (delegado.whatsapp.length < 7 || delegado.whatsapp.length > 15)
  ) {
    errores.whatsapp = "Ingresá un WhatsApp válido con entre 7 y 15 dígitos.";
  }

  if (!Number.isInteger(Number(data.orden)) || Number(data.orden) < 0) {
    errores.orden = "El orden debe ser un entero no negativo.";
  }
  if (typeof data.activo !== "boolean") {
    errores.activo = "El estado activo debe ser booleano.";
  }

  return errores;
};

export const escucharDelegadosDepartamentales = (onChange, onError) =>
  onSnapshot(
    coleccionDelegados(),
    (snapshot) => {
      const delegados = snapshot.docs.map((item) => ({
        id: item.id,
        ...normalizarDelegado(item.data()),
      }));
      onChange(ordenarDelegados(delegados));
    },
    onError
  );

const nombreArchivoSeguro = (nombre) =>
  texto(nombre)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "") || "foto";

const subirFotoDelegado = async (id, archivo) => {
  const errores = validarArchivoFotoDelegado(archivo);
  if (Object.keys(errores).length) {
    const error = new Error("La fotografía no es válida.");
    error.validationErrors = errores;
    throw error;
  }

  const destino = storageRef(
    storage,
    `${DELEGADOS_DEPARTAMENTALES_COLLECTION}/${id}/${nombreArchivoSeguro(
      archivo.name
    )}`
  );
  await uploadBytes(destino, archivo, { contentType: archivo.type });
  return getDownloadURL(destino);
};

const obtenerRutaFotoDelegado = (id, fotoUrl) => {
  const prefijo = `${DELEGADOS_DEPARTAMENTALES_COLLECTION}/${id}/`;
  if (!fotoUrl) return null;

  try {
    const url = new URL(fotoUrl);
    const coincidencia = url.pathname.match(/\/o\/(.+)$/);
    if (!coincidencia) return null;

    const ruta = decodeURIComponent(coincidencia[1]);
    return ruta.startsWith(prefijo) && ruta.length > prefijo.length
      ? ruta
      : null;
  } catch (error) {
    return null;
  }
};

export const guardarDelegadoDepartamental = async ({
  id,
  data,
  archivoFoto,
}) => {
  const payload = normalizarDelegado(data);
  const errores = {
    ...validarDelegado(data),
    ...validarArchivoFotoDelegado(archivoFoto),
  };
  if (Object.keys(errores).length) {
    const error = new Error("Los datos del delegado no son válidos.");
    error.validationErrors = errores;
    throw error;
  }

  const referencia = id
    ? doc(db, DELEGADOS_DEPARTAMENTALES_COLLECTION, id)
    : doc(coleccionDelegados());

  // La fotografía se sube antes de escribir el documento. Si falla, el
  // documento anterior conserva su URL y no se pierde la imagen vigente.
  const fotoUrl = archivoFoto
    ? await subirFotoDelegado(referencia.id, archivoFoto)
    : payload.fotoUrl;

  const documento = { ...payload, fotoUrl };
  await setDoc(referencia, documento);
  return { id: referencia.id, ...documento };
};

export const eliminarDelegado = async ({ id, fotoUrl = "" }) => {
  if (!id) {
    throw new Error("No se indicó el delegado que se desea eliminar.");
  }

  const referencia = doc(db, DELEGADOS_DEPARTAMENTALES_COLLECTION, id);

  // El documento se elimina primero. La fotografía nunca debe impedir ni
  // hacer parecer fallida la eliminación definitiva del registro.
  await deleteDoc(referencia);

  const rutaFoto = obtenerRutaFotoDelegado(id, fotoUrl);
  if (!rutaFoto) {
    return {
      id,
      advertencia: fotoUrl
        ? "El registro fue eliminado, pero la fotografía no se borró porque no se pudo verificar que perteneciera a la carpeta del delegado."
        : "",
    };
  }

  try {
    await deleteObject(storageRef(storage, rutaFoto));
    return { id, advertencia: "" };
  } catch (error) {
    if (error?.code === "storage/object-not-found") {
      return { id, advertencia: "" };
    }

    return {
      id,
      advertencia:
        "El registro fue eliminado, pero no se pudo borrar su fotografía de Firebase Storage.",
    };
  }
};

