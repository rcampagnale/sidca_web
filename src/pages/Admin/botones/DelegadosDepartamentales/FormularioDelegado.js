import React, { useEffect, useRef, useState } from "react";
import { Button } from "primereact/button";
import { Dialog } from "primereact/dialog";
import { Dropdown } from "primereact/dropdown";
import { InputSwitch } from "primereact/inputswitch";
import { InputText } from "primereact/inputtext";
import { InputTextarea } from "primereact/inputtextarea";

import {
  DEPARTAMENTOS_DELEGADOS,
  validarArchivoFotoDelegado,
  validarDelegado,
} from "../../../../services/delegadosDepartamentalesService";
import styles from "./DelegadosDepartamentales.module.css";

const FORMULARIO_INICIAL = {
  departamento: "",
  apellido: "",
  nombre: "",
  cargo: "",
  fotoUrl: "",
  whatsapp: "",
  email: "",
  sede: "",
  horarioAtencion: "",
  orden: 0,
  activo: true,
};

const FOTO_PREVIEW_SIZE = 86;
const FOTO_CANVAS_SIZE = 512;
const FOTO_ZOOM = 1.18;
const MAX_DESPLAZAMIENTO_FOTO = 38;

const limitarDesplazamiento = (valor) =>
  Math.max(-MAX_DESPLAZAMIENTO_FOTO, Math.min(MAX_DESPLAZAMIENTO_FOTO, valor));

const FormularioDelegado = ({
  visible,
  delegado,
  saving,
  onCancel,
  onSave,
}) => {
  const [formulario, setFormulario] = useState(FORMULARIO_INICIAL);
  const [archivoFoto, setArchivoFoto] = useState(null);
  const [fotoPreview, setFotoPreview] = useState("");
  const [fotoPosicion, setFotoPosicion] = useState({ x: 0, y: 0 });
  const [errores, setErrores] = useState({});
  const arrastreFoto = useRef(null);

  useEffect(() => {
    if (!visible) return;
    setFormulario({ ...FORMULARIO_INICIAL, ...(delegado || {}) });
    setArchivoFoto(null);
    setFotoPreview(delegado?.fotoUrl || "");
    setFotoPosicion({ x: 0, y: 0 });
    setErrores({});
  }, [visible, delegado]);

  useEffect(
    () => () => {
      if (fotoPreview && fotoPreview.startsWith("blob:")) {
        URL.revokeObjectURL(fotoPreview);
      }
    },
    [fotoPreview]
  );

  const cambiarCampo = (campo, valor) => {
    setFormulario((actual) => ({ ...actual, [campo]: valor }));
    setErrores((actual) => ({ ...actual, [campo]: "" }));
  };

  const seleccionarFoto = (event) => {
    const archivo = event.target.files?.[0] || null;
    const validacion = validarArchivoFotoDelegado(archivo);
    if (Object.keys(validacion).length) {
      setArchivoFoto(null);
      setErrores((actual) => ({ ...actual, ...validacion }));
      return;
    }

    setArchivoFoto(archivo);
    setFotoPreview(archivo ? URL.createObjectURL(archivo) : formulario.fotoUrl);
    setFotoPosicion({ x: 0, y: 0 });
    setErrores((actual) => ({ ...actual, foto: "" }));
  };

  const iniciarArrastreFoto = (event) => {
    if (!fotoPreview || saving) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    arrastreFoto.current = {
      pointerId: event.pointerId,
      inicioX: event.clientX,
      inicioY: event.clientY,
      posicionInicial: fotoPosicion,
    };
  };

  const moverFoto = (event) => {
    const arrastre = arrastreFoto.current;
    if (!arrastre || arrastre.pointerId !== event.pointerId) return;
    setFotoPosicion({
      x: limitarDesplazamiento(
        arrastre.posicionInicial.x + event.clientX - arrastre.inicioX
      ),
      y: limitarDesplazamiento(
        arrastre.posicionInicial.y + event.clientY - arrastre.inicioY
      ),
    });
  };

  const terminarArrastreFoto = (event) => {
    const arrastre = arrastreFoto.current;
    if (!arrastre || arrastre.pointerId !== event.pointerId) return;
    arrastreFoto.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  const prepararFotoParaGuardar = async () => {
    const fotoSeMovio = fotoPosicion.x !== 0 || fotoPosicion.y !== 0;
    if (!fotoPreview || (!archivoFoto && !fotoSeMovio)) return null;

    try {
      const imagen = await new Promise((resolve, reject) => {
        const elemento = new Image();
        elemento.crossOrigin = "anonymous";
        elemento.onload = () => resolve(elemento);
        elemento.onerror = reject;
        elemento.src = fotoPreview;
      });
      if (!imagen.naturalWidth || !imagen.naturalHeight) {
        throw new Error("La fotografía no tiene dimensiones válidas.");
      }
      const canvas = document.createElement("canvas");
      canvas.width = FOTO_CANVAS_SIZE;
      canvas.height = FOTO_CANVAS_SIZE;
      const contexto = canvas.getContext("2d");
      if (!contexto) throw new Error("No se pudo preparar el recorte.");

      const escalaBase = Math.max(
        FOTO_CANVAS_SIZE / imagen.naturalWidth,
        FOTO_CANVAS_SIZE / imagen.naturalHeight
      );
      const escala = escalaBase * FOTO_ZOOM;
      const ancho = imagen.naturalWidth * escala;
      const alto = imagen.naturalHeight * escala;
      const factorPosicion = FOTO_CANVAS_SIZE / FOTO_PREVIEW_SIZE;
      const izquierda =
        (FOTO_CANVAS_SIZE - ancho) / 2 + fotoPosicion.x * factorPosicion;
      const arriba =
        (FOTO_CANVAS_SIZE - alto) / 2 + fotoPosicion.y * factorPosicion;

      contexto.drawImage(imagen, izquierda, arriba, ancho, alto);
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9)
      );
      if (!blob) throw new Error("No se pudo generar el recorte.");

      const nombreBase = archivoFoto?.name
        ? archivoFoto.name.replace(/\.[^.]+$/, "") || "delegado"
        : "delegado";
      return new File([blob], `${nombreBase}-recortada.jpg`, {
        type: "image/jpeg",
      });
    } catch (error) {
      console.warn("No se pudo preparar el recorte de la fotografía:", error);
      if (!archivoFoto && fotoSeMovio) {
        const errorFoto = new Error(
          "No se pudo ajustar la fotografía actual. Seleccioná nuevamente el archivo para moverla."
        );
        errorFoto.validationErrors = { foto: errorFoto.message };
        throw errorFoto;
      }
      return archivoFoto || null;
    }
  };

  const guardar = async (event) => {
    event.preventDefault();
    const validacion = validarDelegado(formulario);
    const erroresFoto = validarArchivoFotoDelegado(archivoFoto);
    const todosLosErrores = { ...validacion, ...erroresFoto };
    setErrores(todosLosErrores);
    if (Object.keys(todosLosErrores).length) return;
    try {
      await onSave({
        data: formulario,
        archivoFoto: await prepararFotoParaGuardar(),
      });
    } catch (saveError) {
      setErrores((actual) => ({
        ...actual,
        ...(saveError.validationErrors || {
          foto: saveError.message || "No se pudo preparar la fotografía.",
        }),
      }));
    }
  };

  const campo = (nombre) => (
    <small className={styles.error}>{errores[nombre] || ""}</small>
  );

  return (
    <Dialog
      header={delegado ? "Editar delegado" : "Nuevo delegado"}
      visible={visible}
      modal
      className={styles.formDialog}
      style={{ width: "min(820px, 96vw)" }}
      onHide={() => !saving && onCancel()}
      closable={!saving}
    >
      <form className={styles.formulario} onSubmit={guardar}>
        <div className={styles.fotoPanel}>
          <div
            className={`${styles.fotoPreview} ${fotoPreview ? styles.fotoPreviewEditable : ""}`}
            onPointerDown={iniciarArrastreFoto}
            onPointerMove={moverFoto}
            onPointerUp={terminarArrastreFoto}
            onPointerCancel={terminarArrastreFoto}
            aria-label={fotoPreview ? "Arrastrá la fotografía para reubicarla" : undefined}
          >
            {fotoPreview ? (
              <img
                src={fotoPreview}
                alt="Vista previa del delegado"
                draggable="false"
                style={{
                  transform: `translate(${fotoPosicion.x}px, ${fotoPosicion.y}px) scale(${fotoPreview ? FOTO_ZOOM : 1})`,
                }}
              />
            ) : (
              <i className="pi pi-user" aria-hidden="true" />
            )}
          </div>
          <div className={styles.fotoControles}>
            <span className={styles.campoEtiqueta}>Fotografía</span>
            <label htmlFor="delegado-foto" className={styles.botonFoto}>
              <i className="pi pi-upload" aria-hidden="true" />
              {archivoFoto || formulario.fotoUrl
                ? "Cambiar fotografía"
                : "Seleccionar fotografía"}
            </label>
            <input
              id="delegado-foto"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={seleccionarFoto}
              onClick={(event) => {
                event.currentTarget.value = "";
              }}
              disabled={saving}
              className={styles.inputFoto}
              aria-describedby="delegado-foto-nombre delegado-foto-ayuda"
            />
            <span
              id="delegado-foto-nombre"
              className={styles.archivoNombre}
              title={archivoFoto?.name || ""}
            >
              {archivoFoto?.name || (formulario.fotoUrl
                ? "Fotografía actual conservada"
                : "Ninguna fotografía seleccionada")}
            </span>
            <small id="delegado-foto-ayuda" className={styles.helpText}>
              JPG, PNG o WebP. Máximo 5 MB.
            </small>
            {fotoPreview && (
              <>
                <small className={styles.arrastreAyuda}>
                  Arrastrá la imagen para ubicarla. Al guardar se conservará este recorte.
                </small>
                <Button
                  type="button"
                  label="Centrar imagen"
                  icon="pi pi-refresh"
                  className="p-button-text p-button-sm"
                  onClick={() => setFotoPosicion({ x: 0, y: 0 })}
                  disabled={saving}
                />
              </>
            )}
            {campo("foto")}
          </div>
        </div>

        <div className={styles.formGrid}>
          <div className={styles.formRow}>
            <label htmlFor="delegado-departamento">Departamento *</label>
            <Dropdown
              id="delegado-departamento"
              value={formulario.departamento}
              options={DEPARTAMENTOS_DELEGADOS}
              onChange={(event) => cambiarCampo("departamento", event.value)}
              placeholder="Seleccionar departamento"
              emptyMessage="No hay opciones disponibles"
              emptyFilterMessage="No se encontraron resultados"
              disabled={saving}
            />
            {campo("departamento")}
          </div>

          <div className={styles.formRow}>
            <label htmlFor="delegado-apellido">Apellido *</label>
            <InputText
              id="delegado-apellido"
              value={formulario.apellido}
              onChange={(event) => cambiarCampo("apellido", event.target.value)}
              disabled={saving}
            />
            {campo("apellido")}
          </div>

          <div className={styles.formRow}>
            <label htmlFor="delegado-nombre">Nombre *</label>
            <InputText
              id="delegado-nombre"
              value={formulario.nombre}
              onChange={(event) => cambiarCampo("nombre", event.target.value)}
              disabled={saving}
            />
            {campo("nombre")}
          </div>

          <div className={styles.formRowFull}>
            <label htmlFor="delegado-cargo">Cargo o función *</label>
            <InputText
              id="delegado-cargo"
              value={formulario.cargo}
              onChange={(event) => cambiarCampo("cargo", event.target.value)}
              disabled={saving}
            />
            {campo("cargo")}
          </div>

          <div className={styles.formRow}>
            <label htmlFor="delegado-whatsapp">WhatsApp</label>
            <InputText
              id="delegado-whatsapp"
              value={formulario.whatsapp}
              onChange={(event) => cambiarCampo("whatsapp", event.target.value)}
              inputMode="tel"
              placeholder="549383..."
              disabled={saving}
            />
            {campo("whatsapp")}
          </div>

          <div className={styles.formRow}>
            <label htmlFor="delegado-email">Correo electrónico</label>
            <InputText
              id="delegado-email"
              type="email"
              value={formulario.email}
              onChange={(event) => cambiarCampo("email", event.target.value)}
              disabled={saving}
            />
            {campo("email")}
          </div>

          <div className={styles.formRowFull}>
            <label htmlFor="delegado-sede">Domicilio de la sede</label>
            <InputText
              id="delegado-sede"
              value={formulario.sede}
              onChange={(event) => cambiarCampo("sede", event.target.value)}
              disabled={saving}
            />
          </div>

          <div className={styles.formRowFull}>
            <label htmlFor="delegado-horario">Horario de atención</label>
            <InputTextarea
              id="delegado-horario"
              value={formulario.horarioAtencion}
              onChange={(event) => cambiarCampo("horarioAtencion", event.target.value)}
              rows={2}
              autoResize
              disabled={saving}
            />
          </div>

          <div className={styles.formRow}>
            <label htmlFor="delegado-orden">Orden de visualización *</label>
            <InputText
              id="delegado-orden"
              type="number"
              min="0"
              step="1"
              value={formulario.orden}
              onChange={(event) => cambiarCampo("orden", event.target.value)}
              disabled={saving}
            />
            {campo("orden")}
          </div>
        </div>

        <div className={styles.estadoRow}>
          <InputSwitch
            inputId="delegado-activo"
            checked={formulario.activo}
            onChange={(event) => cambiarCampo("activo", event.value === true)}
            disabled={saving}
          />
          <label htmlFor="delegado-activo">Activo y visible en la APP</label>
        </div>

        <div className={styles.dialogActions}>
          <Button
            type="button"
            label="Cancelar"
            icon="pi pi-times"
            className="p-button-text"
            onClick={onCancel}
            disabled={saving}
          />
          <Button
            type="submit"
            label="Guardar delegado"
            icon="pi pi-save"
            severity="success"
            loading={saving}
          />
        </div>
      </form>
    </Dialog>
  );
};

export default FormularioDelegado;
