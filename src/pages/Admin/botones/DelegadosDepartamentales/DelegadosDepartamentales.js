import React, { useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "primereact/avatar";
import { Button } from "primereact/button";
import { Column } from "primereact/column";
import { ConfirmDialog, confirmDialog } from "primereact/confirmdialog";
import { DataTable } from "primereact/datatable";
import { Dialog } from "primereact/dialog";
import { Dropdown } from "primereact/dropdown";
import { InputText } from "primereact/inputtext";
import { Message } from "primereact/message";
import { ProgressSpinner } from "primereact/progressspinner";
import { Tag } from "primereact/tag";
import { Toast } from "primereact/toast";

import {
  DEPARTAMENTOS_DELEGADOS,
  eliminarDelegado as eliminarDelegadoService,
  escucharDelegadosDepartamentales,
  guardarDelegadoDepartamental,
} from "../../../../services/delegadosDepartamentalesService";
import FormularioDelegado from "./FormularioDelegado";
import styles from "./DelegadosDepartamentales.module.css";

const ESTADOS = [
  { label: "Todos los estados", value: "todos" },
  { label: "Activos", value: "activos" },
  { label: "Inactivos", value: "inactivos" },
];

const normalizarTextoBusqueda = (valor) =>
  String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es")
    .trim();

const normalizarWhatsappParaLink = (valor) => {
  const digitos = String(valor || "").replace(/\D/g, "");
  if (!digitos) return "";
  if (digitos.startsWith("549")) return digitos;
  if (digitos.startsWith("54")) return `549${digitos.slice(2)}`;
  return `549${digitos}`;
};

const DelegadosDepartamentales = ({ visible, onHide }) => {
  const toast = useRef(null);
  const [delegados, setDelegados] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [departamentoFiltro, setDepartamentoFiltro] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState("todos");
  const [formVisible, setFormVisible] = useState(false);
  const [delegadoEditado, setDelegadoEditado] = useState(null);
  const [saving, setSaving] = useState(false);
  const [eliminandoId, setEliminandoId] = useState(null);

  useEffect(() => {
    if (!visible) return undefined;

    setLoading(true);
    setError("");
    const unsubscribe = escucharDelegadosDepartamentales(
      (items) => {
        setDelegados(items);
        setLoading(false);
      },
      (loadError) => {
        console.error("Error al cargar delegados departamentales:", loadError);
        setError("No se pudieron cargar los delegados departamentales.");
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [visible]);

  const delegadosFiltrados = useMemo(() => {
    const termino = normalizarTextoBusqueda(busqueda);
    return delegados.filter((delegado) => {
      const textoDelegado = normalizarTextoBusqueda(
        `${delegado.apellido} ${delegado.nombre} ${delegado.departamento}`
      );
      const coincideBusqueda = !termino || textoDelegado.includes(termino);
      const coincideDepartamento =
        !departamentoFiltro || delegado.departamento === departamentoFiltro;
      const coincideEstado =
        estadoFiltro === "todos" ||
        (estadoFiltro === "activos" && delegado.activo) ||
        (estadoFiltro === "inactivos" && !delegado.activo);
      return coincideBusqueda && coincideDepartamento && coincideEstado;
    });
  }, [busqueda, departamentoFiltro, estadoFiltro, delegados]);

  const departamentosActivos = useMemo(
    () =>
      new Set(
        delegados
          .filter((delegado) => delegado.activo)
          .map((delegado) => delegado.departamento)
      ).size,
    [delegados]
  );

  const delegadosActivos = useMemo(
    () => delegados.filter((delegado) => delegado.activo).length,
    [delegados]
  );

  const porcentajeCobertura = Math.round(
    (departamentosActivos / DEPARTAMENTOS_DELEGADOS.length) * 100
  );

  const abrirNuevo = () => {
    setDelegadoEditado(null);
    setFormVisible(true);
  };

  const editar = (delegado) => {
    setDelegadoEditado(delegado);
    setFormVisible(true);
  };

  const guardar = async ({ data, archivoFoto }) => {
    setSaving(true);
    try {
      await guardarDelegadoDepartamental({
        id: delegadoEditado?.id,
        data,
        archivoFoto,
      });
      setFormVisible(false);
      setDelegadoEditado(null);
      toast.current?.show({
        severity: "success",
        summary: delegadoEditado ? "Delegado actualizado" : "Delegado creado",
        detail: "La representación departamental fue guardada correctamente.",
      });
    } catch (saveError) {
      const validationErrors = saveError.validationErrors || {};
      const detalle = Object.values(validationErrors)[0] ||
        "No se pudo guardar el delegado.";
      toast.current?.show({
        severity: "error",
        summary: "Error al guardar",
        detail: detalle,
      });
    } finally {
      setSaving(false);
    }
  };

  const eliminarDelegado = (delegado) => {
    if (eliminandoId) return;

    const nombre = `${delegado.apellido}, ${delegado.nombre}`;
    confirmDialog({
      message: (
        <div className={styles.confirmacionEliminacion}>
          <p><strong>{nombre}</strong></p>
          <p>Departamento: {delegado.departamento}</p>
          <p>¿Estás seguro de que deseas eliminar este delegado departamental?</p>
          <p className={styles.advertenciaEliminacion}>
            Esta acción eliminará definitivamente el registro y no se puede deshacer.
          </p>
        </div>
      ),
      header: "Eliminar delegado",
      icon: "pi pi-exclamation-triangle",
      acceptLabel: "Eliminar delegado",
      rejectLabel: "Cancelar",
      acceptClassName: "p-button-danger",
      accept: async () => {
        if (eliminandoId) return;
        setEliminandoId(delegado.id);
        try {
          const resultado = await eliminarDelegadoService({
            id: delegado.id,
            fotoUrl: delegado.fotoUrl,
          });
          toast.current?.show({
            severity: "success",
            summary: "Delegado eliminado",
            detail: `${nombre} fue eliminado correctamente.`,
          });
          if (resultado.advertencia) {
            toast.current?.show({
              severity: "warn",
              summary: "Fotografía no eliminada",
              detail: resultado.advertencia,
            });
          }
        } catch (deleteError) {
          toast.current?.show({
            severity: "error",
            summary: "No se pudo eliminar",
            detail: deleteError.message || "Intentá nuevamente.",
          });
        } finally {
          setEliminandoId(null);
        }
      },
    });
  };

  const fotoBody = (delegado, variante = "tabla") => {
    const iniciales = `${delegado.apellido?.[0] || ""}${delegado.nombre?.[0] || ""}`.toUpperCase();
    const claseFoto = variante === "tarjeta" ? styles.fotoTarjeta : styles.fotoTabla;
    const claseAvatar = variante === "tarjeta" ? styles.avatarTarjeta : styles.avatarTabla;
    return delegado.fotoUrl ? (
      <img
        className={claseFoto}
        src={delegado.fotoUrl}
        alt={`Fotografía de ${delegado.apellido}, ${delegado.nombre}`}
      />
    ) : (
      <Avatar label={iniciales || "D"} shape="circle" className={claseAvatar} />
    );
  };

  const nombreBody = (delegado) => (
    <div className={styles.nombreTabla}>
      <strong>{delegado.apellido}, {delegado.nombre}</strong>
      <small>{delegado.sede || "Sede no informada"}</small>
    </div>
  );

  const whatsappBody = (delegado) =>
    delegado.whatsapp ? (
      <a
        href={`https://wa.me/${normalizarWhatsappParaLink(delegado.whatsapp)}`}
        target="_blank"
        rel="noreferrer"
        className={styles.whatsapp}
      >
        <i className="pi pi-whatsapp" aria-hidden="true" /> {delegado.whatsapp}
      </a>
    ) : (
      <span className={styles.sinDato}>Sin informar</span>
    );

  const estadoBody = (delegado) => (
    <Tag
      value={delegado.activo ? "Activo" : "Inactivo"}
      severity={delegado.activo ? "success" : "secondary"}
    />
  );

  const accionesBody = (delegado) => (
    <div className={styles.accionesTabla}>
      <Button
        icon="pi pi-pencil"
        className="p-button-rounded p-button-text p-button-warning p-button-sm"
        tooltip="Editar delegado"
        aria-label={`Editar a ${delegado.apellido}, ${delegado.nombre}`}
        onClick={() => editar(delegado)}
        disabled={Boolean(eliminandoId)}
      />
      <Button
        icon="pi pi-trash"
        className="p-button-rounded p-button-text p-button-danger p-button-sm"
        tooltip="Eliminar delegado"
        aria-label={`Eliminar a ${delegado.apellido}, ${delegado.nombre}`}
        onClick={() => eliminarDelegado(delegado)}
        disabled={Boolean(eliminandoId)}
      />
    </div>
  );

  const tarjetaDelegado = (delegado) => (
    <article className={styles.tarjetaDelegado} key={delegado.id}>
      <div className={styles.tarjetaPrincipal}>
        {fotoBody(delegado, "tarjeta")}
        <div className={styles.tarjetaIdentidad}>
          <strong>{delegado.apellido}, {delegado.nombre}</strong>
          <span>{delegado.cargo || "Cargo no informado"}</span>
        </div>
        {estadoBody(delegado)}
      </div>

      <div className={styles.tarjetaDatos}>
        <span>
          <i className="pi pi-map-marker" aria-hidden="true" />
          {delegado.departamento || "Departamento no informado"}
        </span>
        {delegado.sede && (
          <span>
            <i className="pi pi-building" aria-hidden="true" />
            {delegado.sede}
          </span>
        )}
        {delegado.whatsapp && (
          <span>{whatsappBody(delegado)}</span>
        )}
      </div>

      <div className={styles.accionesTarjeta}>
        <Button
          label="Editar"
          icon="pi pi-pencil"
          className="p-button-outlined p-button-warning p-button-sm"
          tooltip="Editar delegado"
          aria-label={`Editar a ${delegado.apellido}, ${delegado.nombre}`}
          onClick={() => editar(delegado)}
          disabled={Boolean(eliminandoId)}
        />
        <Button
          label="Eliminar"
          icon="pi pi-trash"
          severity="danger"
          className="p-button-sm p-button-danger"
          tooltip="Eliminar delegado"
          aria-label={`Eliminar a ${delegado.apellido}, ${delegado.nombre}`}
          onClick={() => eliminarDelegado(delegado)}
          disabled={Boolean(eliminandoId)}
        />
      </div>
    </article>
  );

  return (
    <>
      <Toast ref={toast} />
      <ConfirmDialog />
      <Dialog
        header={
          <div className={styles.dialogHeader}>
            <strong>Delegados Departamentales</strong>
            <span>Gestión de la representación territorial de SIDCA.</span>
          </div>
        }
        visible={visible}
        modal
        className={styles.mainDialog}
        style={{ width: "min(1180px, 97vw)" }}
        onHide={onHide}
      >
        <section className={styles.panel}>
          <div className={styles.indicadores}>
            <div className={styles.indicador}>
              <span>Departamentos</span>
              <strong>{DEPARTAMENTOS_DELEGADOS.length}</strong>
            </div>
            <div className={styles.indicadorActivo}>
              <span>Con representación</span>
              <strong>{departamentosActivos}</strong>
            </div>
            <div className={styles.indicador}>
              <span>Activos</span>
              <strong>{delegadosActivos}</strong>
            </div>
            <div className={styles.cobertura}>
              <div className={styles.coberturaEncabezado}>
                <span>Cobertura territorial</span>
                <strong>{porcentajeCobertura}%</strong>
              </div>
              <div
                className={styles.barraCobertura}
                role="progressbar"
                aria-label="Cobertura territorial"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={porcentajeCobertura}
              >
                <span style={{ width: `${porcentajeCobertura}%` }} />
              </div>
              <small>
                {departamentosActivos} de {DEPARTAMENTOS_DELEGADOS.length} departamentos con representación activa
              </small>
            </div>
          </div>

          <div className={styles.toolbar}>
            <span className="p-input-icon-left">
              <i className="pi pi-search" />
              <InputText
                value={busqueda}
                onChange={(event) => setBusqueda(event.target.value)}
                placeholder="Buscar por nombre o departamento"
                aria-label="Buscar por nombre o departamento"
              />
            </span>
            <Dropdown
              value={departamentoFiltro}
              options={[{ label: "Todos", value: "" }, ...DEPARTAMENTOS_DELEGADOS.map((item) => ({ label: item, value: item }))]}
              onChange={(event) => setDepartamentoFiltro(event.value)}
              placeholder="Filtrar departamento"
              emptyMessage="No hay opciones disponibles"
              emptyFilterMessage="No se encontraron resultados"
              className={styles.filtro}
            />
            <Dropdown
              value={estadoFiltro}
              options={ESTADOS}
              onChange={(event) => setEstadoFiltro(event.value)}
              emptyMessage="No hay opciones disponibles"
              emptyFilterMessage="No se encontraron resultados"
              className={styles.filtro}
            />
            <Button
              label="Nuevo delegado"
              icon="pi pi-plus"
              severity="warning"
              onClick={abrirNuevo}
            />
          </div>

          {error && (
            <Message
              severity="error"
              text={error}
              className={styles.mensaje}
            />
          )}

          {loading ? (
            <div className={styles.cargando}>
              <ProgressSpinner style={{ width: 38, height: 38 }} />
              <span>Cargando delegados departamentales…</span>
            </div>
          ) : (
            <>
              <div className={styles.tablaEscritorio}>
                <DataTable
                  value={delegadosFiltrados}
                  dataKey="id"
                  responsiveLayout="scroll"
                  className={styles.tabla}
                  emptyMessage="No hay delegados que coincidan con los filtros."
                  rowHover
                >
                  <Column header="Foto" body={fotoBody} style={{ width: "74px" }} />
                  <Column header="Apellido y nombre" body={nombreBody} />
                  <Column field="departamento" header="Departamento" />
                  <Column field="cargo" header="Cargo" />
                  <Column header="WhatsApp" body={whatsappBody} />
                  <Column header="Estado" body={estadoBody} />
                  <Column header="Acciones" body={accionesBody} style={{ width: "120px" }} />
                </DataTable>
              </div>
              <div className={styles.tarjetasMoviles}>
                {delegadosFiltrados.length ? (
                  delegadosFiltrados.map(tarjetaDelegado)
                ) : (
                  <div className={styles.sinResultados}>
                    No hay delegados que coincidan con los filtros.
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </Dialog>

      <FormularioDelegado
        visible={formVisible}
        delegado={delegadoEditado}
        saving={saving}
        onCancel={() => !saving && setFormVisible(false)}
        onSave={guardar}
      />
    </>
  );
};

export default DelegadosDepartamentales;
