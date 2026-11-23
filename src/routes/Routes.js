import React, { useEffect } from "react";
import { BrowserRouter, Route, Switch, Redirect } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";

import PublicRoute from "./PublicRoute";
import PrivateRoute from "./PrivateRoute";
import AdminRoute from "./AdminRoute";

import LoginAdmin from "../pages/Admin/LoginAdmin/LoginAdmin";
import NotFound from "../components/NotFound/NotFound";
import NuevoAfiliado from "../pages/Admin/NuevoAfiliado/NuevoAfiliado";
import NuevoCurso from "../pages/Admin/NuevoCurso/NuevoCurso";
import NuevoEnlace from "../pages/Admin/NuevoEnlace/NuevoEnlace";
import NuevoAsesoramiento from "../pages/Admin/NuevoAsesoramiento/NuevoAsesoramiento";
import NuevaNovedad from "../pages/Admin/NuevaNovedad/NuevaNovedad";
import Admin from "../pages/Admin/Admin/Admin";
import Enlaces from "../pages/Admin/Enlaces/Enlaces";
import AfiliadosNuevos from "../pages/Admin/AfiliadosNuevos/AfiliadosNuevos";
import Cursos from "../pages/Admin/Cursos/Cursos";
import CertificadosAdmin from "../pages/Admin/Certificados/CertificadosAdmin";
import ValidarCertificadoQr from "../pages/ValidarCertificado/ValidarCertificadoQr";
import ValidadorCertificados from "../pages/ValidarCertificado/ValidadorCertificados";
import ValidadorCena from "../pages/ValidarCena/ValidadorCena";
import ValidatorShell from "../pages/ValidarCertificado/components/ValidatorShell";
import InicioValidador from "../pages/ValidarCertificado/InicioValidador";
import GestionInstitucionalInicio from "../pages/GestionInstitucional/GestionInstitucionalInicio";
import Asesoramiento from "../pages/Admin/Asesoramiento/Asesoramiento";
import Novedades from "../pages/Admin/Novedades/Novedades";
import NovedadesUser from "../pages/Novedades/Novedades";
import Usuarios from "../pages/Admin/Usuarios/Usuarios";
import Nosotros from "../pages/Nosotros/Nosotros";
import Contacto from "../pages/Contacto/Contacto";
import Capacitaciones from "../pages/Capacitaciones/Capacitaciones";
import CasaDelDocente from "../pages/CasaDelDocente/CasaDelDocente";
import Turismo from "../pages/Turismo/Turismo";
import Predio from "../pages/Predio/Predio";
import LoginUser from "../pages/LoginUser/LoginUser";
import Home from "../pages/Home/Home";
import Cuotas from "../pages/Cuotas/Cuotas";
import CuotasAdmin from "../pages/Admin/Cuotas/Cuotas";
import Logout from "../pages/Logout/Logout";
import NuevaCuota from "../pages/Admin/NuevaCuota/NuevaCuota";
import Transacciones from "../pages/Admin/Transacciones/Transacciones";
import TransaccionesUsuario from "../pages/Admin/TransaccionesUsuario/TransaccionesUsuario";
import LogoutAdmin from "../pages/Admin/LogoutAdmin/LogoutAdmin";
import CursosUser from "../pages/Capacitaciones/Cursos/Cursos";
import Afiliacion from "../pages/Afiliacion/Afiliacion";
import HabilitarBotones from "../pages/Admin/botones/habilitarbotones";
import ListaAsistencia from "../pages/Admin/ListaAsistencia/ListaAsistencia";
import Adherentes from "../pages/Admin/Adherentes/Adherentes";
import MiRegistro from "../pages/Capacitaciones/RegistroAsistencia/MiRegistro";
import Credencial from "../pages/Credencial/Credencial";
import AfiliadosDashboard from "../pages/Admin/AfiliadosDashboard/AfiliadosDashboard";
import ReservaCasaDocente from "../pages/ReservaCasaDocente/ReservaCasaDocente";
import ReservaCasaDocenteAdmin from "../pages/Admin/ReservaCasaDocente/ReservaCasaDocenteAdmin";
import AfiliadoActualizado from "../pages/Admin/AfiliadoActualizado/AfiliadoActualizado";
import Convenio from "../pages/Convenios/Convenios";

// Nueva página administrativa: Servicios Contratados
import Servicios from "../pages/Admin/Servicios/Servicios";
import GestionDelegadosAdmin from "../pages/Admin/GestionDelegadosAdmin/GestionDelegadosAdmin";
import GestionDelegadosUsuario from "../pages/Delegado/GestionDelegadosUsuario/GestionDelegadosUsuario";
import GestionPagosAdmin from "../pages/Admin/GestionPagos/GestionPagosAdmin";
import GestionCenaAdmin from "../pages/Admin/GestionCena/GestionCenaAdmin";
import GestionPagos from "../pages/GestionPagos/GestionPagos";
import PagoResultado from "../pages/GestionPagos/PagoResultado";

// Página pública Comercio
import Comercio from "../pages/Comercio/comercio";
import ComercioLogin from "../pages/Comercio/ComercioLogin";
import SeleccionAccesoAdministracion from "../pages/Administracion/SeleccionAccesoAdministracion";

// Oficina de Gestión - Administrador
import OficinaGestionAdmin from "../pages/Admin/OficinaGestion/OficinaGestionAdmin";
import TitularizacionPage from "../pages/Admin/OficinaGestion/Titularizacion/TitularizacionPage";
import TitularizacionImportPage from "../pages/Admin/OficinaGestion/Titularizacion/TitularizacionImportPage";
import TitularizacionPendientesPage from "../pages/Admin/OficinaGestion/Titularizacion/TitularizacionPendientesPage";

// Oficina de Gestión - Usuario
import OficinaGestion from "../pages/OficinaGestion/OficinaGestion";

// Oficina de Gestión - Formulario público
import FormularioGestionPublico from "../pages/OficinaGestion/FormularioGestionPublico";
import MenuNavegacion from "../pages/Prototipos/MenuNavegacion/MenuNavegacion";
import ServiciosContratadosPrototipo from "../pages/Prototipos/ServiciosContratados/ServiciosContratados";

import { getCategories } from "../redux/reducers/categorias/actions";

const RootPublicRoute = ({ location }) => {
  const search = location?.search || "";
  const params = new URLSearchParams(search);
  const mercadoPagoStatus = String(
    params.get("mp") ||
      params.get("status") ||
      params.get("collection_status") ||
      ""
  ).toLowerCase();
  const isMercadoPagoReturn =
    params.has("mp") ||
    params.has("collection_id") ||
    params.has("payment_id") ||
    params.has("external_reference");

  if (isMercadoPagoReturn) {
    const pathname =
      mercadoPagoStatus === "failure" ||
      mercadoPagoStatus === "rejected" ||
      mercadoPagoStatus === "null"
        ? "/pagos/error"
        : mercadoPagoStatus === "pending" ||
          mercadoPagoStatus === "in_process"
        ? "/pagos/pendiente"
        : "/pagos/resultado";

    return (
      <Redirect
        to={{
          pathname,
          search,
        }}
      />
    );
  }

  return <PublicRoute exact path="/" component={LoginUser} fullBleed />;
};

const AppRouter = () => {
  const categorias = useSelector((state) => state.categorias);
  const dispatch = useDispatch();

  useEffect(() => {
    if (!categorias.categorias) {
      dispatch(getCategories());
    }
  }, [categorias.categorias, dispatch]);

  return (
    <BrowserRouter basename={"/"}>
      <Switch>
        {/* ===========================
            VALIDACIÓN DE CERTIFICADO POR QR

            Route normal, NO AdminRoute / PrivateRoute / PublicRoute: la
            consulta usa el token del QR y no requiere sesión Firebase. La
            acción administrativa de registrar una validación permanece
            protegida en su endpoint separado.

            Va primera para que ningún patrón anterior la capture.
        =========================== */}
        <Route
          exact
          path="/validar-certificado/:cursoId/:token"
          component={ValidarCertificadoQr}
        />
        <Route exact path="/validar-cena/:token" component={ValidadorCena} />
        <Route exact path="/validar-cena" component={ValidadorCena} />
        <Route exact path="/gestion-institucional" component={GestionInstitucionalInicio} />
        <Route
          exact
          path="/gestion-institucional/nosotros"
          render={() => (
            <ValidatorShell modulo={null}>
              <Nosotros modoValidador />
            </ValidatorShell>
          )}
        />
        <Route
          exact
          path="/gestion-institucional/convenios"
          render={() => (
            <ValidatorShell modulo={null}>
              <Convenio />
            </ValidatorShell>
          )}
        />
        <Route
          exact
          path="/gestion-institucional/contacto"
          render={() => (
            <ValidatorShell modulo={null}>
              <Contacto />
            </ValidatorShell>
          )}
        />
        {/* Páginas informativas de la sesión de validación.

            Van ANTES de /validar-certificados: sin `exact` en aquella, un
            patrón más general las capturaría.

            No usan PrivateRoute ni AdminRoute: esos guards miran la sesión del
            afiliado y la del panel, no validatorAuth. La protección la aplica
            ValidatorShell, que espera a que Firebase restaure la sesión y
            redirige a /validar-certificados si no hay ninguna utilizable.

            El contenido se reutiliza tal cual; Nosotros recibe modoValidador
            para ocultar los accesos que pertenecen al afiliado. */}
        {/* Inicio del validador: la misma portada de /home —imagen
            institucional, Convenios Comercio y Convenios Hoteles—, sin la
            lógica de cuotas del afiliado.

            Ojo: la RAÍZ /validar-certificados no es el inicio, es el escáner
            QR. La portada vive en /inicio. */}
        <Route
          exact
          path="/validar-certificados/inicio"
          component={InicioValidador}
        />
        <Route
          exact
          path="/validar-certificados/nosotros"
          render={() => <Redirect to="/gestion-institucional/nosotros" />}
        />
        <Route
          exact
          path="/validar-certificados/convenios"
          render={() => <Redirect to="/gestion-institucional/convenios" />}
        />
        <Route
          exact
          path="/validar-certificados/contacto"
          render={() => <Redirect to="/gestion-institucional/contacto" />}
        />

        <Route
          exact
          path="/validar-certificados"
          component={ValidadorCertificados}
        />

        <Route
          exact
          path="/prototipos/menu-navegacion"
          component={MenuNavegacion}
        />
        <Route
          exact
          path="/prototipos/servicios-contratados"
          component={ServiciosContratadosPrototipo}
        />
        {/* ===========================
            WEB PÚBLICA
        =========================== */}

        <Route
          exact
          path="/"
          component={RootPublicRoute}
        />

        <PublicRoute
          exact
          path="/reserva-casa-docente"
          component={ReservaCasaDocente}
          allowAuthenticated={true}
        />

        <PublicRoute exact path="/logout" component={Logout} />

        <Route exact path="/afiliacion" component={Afiliacion} />

        {/* LOGIN EXCLUSIVO PARA COMERCIO */}
        <PublicRoute
          exact
          path="/administracion"
          component={SeleccionAccesoAdministracion}
          allowAuthenticated={true}
          fullBleed
        />

        <PublicRoute
          exact
          path="/comercio-login"
          component={ComercioLogin}
          allowAuthenticated={true}
        />

        {/* PÁGINA PÚBLICA COMERCIO */}
        <PublicRoute
          exact
          path="/comercio"
          component={Comercio}
          allowAuthenticated={true}
        />

        {/* RED DE CONVENIOS PÚBLICA */}
        <PublicRoute
          exact
          path="/Convenios"
          component={Convenio}
          allowAuthenticated={true}
          fullBleed
        />

        {/* OFICINA DE GESTIÓN - FORMULARIO PÚBLICO */}
        <Route
          exact
          path="/oficina-gestion/formulario/:id"
          component={FormularioGestionPublico}
        />

        {/* ===========================
            USUARIO PRIVADO
        =========================== */}

        <PrivateRoute exact path="/home" component={Home} />

        <PrivateRoute exact path="/Credencial" component={Credencial} />

        <PrivateRoute
          exact
          path="/nosotros"
          component={Nosotros}
          fullBleed
        />

        <PrivateRoute
          exact
          path="/contacto"
          component={Contacto}
          fullBleed
        />

        <PrivateRoute exact path="/novedades" component={NovedadesUser} />

        <PrivateRoute exact path="/capacitaciones" component={Capacitaciones} />

        {/* OFICINA DE GESTIÓN - USUARIO */}
        <PrivateRoute
          exact
          path="/oficina-gestion"
          component={OficinaGestion}
        />

        <PrivateRoute
          exact
          path="/capacitaciones/registro-asistencia"
          component={MiRegistro}
        />

        {/* Alias opcionales */}
        <Route
          exact
          path="/Credencial/"
          render={() => <Redirect to="/Credencial/credencial.js" />}
        />

        <Route
          exact
          path="/Capacitaciones/RegistroAsistencia"
          render={() => <Redirect to="/capacitaciones/registro-asistencia" />}
        />

        <Route
          exact
          path="/mi-asistencia"
          render={() => <Redirect to="/capacitaciones/registro-asistencia" />}
        />

        <PrivateRoute
          exact
          path="/capacitaciones/:type"
          component={CursosUser}
        />

        <PrivateRoute
          exact
          path="/casa-del-docente"
          component={CasaDelDocente}
        />

        <PrivateRoute exact path="/turismo" component={Turismo} />

        <PrivateRoute exact path="/predio" component={Predio} />

        <PrivateRoute exact path="/cuotas" component={Cuotas} />

        <PrivateRoute
          exact
          path="/delegado/gestion-delegados"
          component={GestionDelegadosUsuario}
        />

        <PrivateRoute exact path="/gestion-pagos" component={GestionPagos} />
        <PrivateRoute exact path="/pagos/resultado" component={PagoResultado} />
        <PrivateRoute exact path="/pagos/pendiente" component={PagoResultado} />
        <PrivateRoute exact path="/pagos/error" component={PagoResultado} />

        {/* ===========================
            ADMIN
        =========================== */}

        <PublicRoute
          exact
          path="/admin/login"
          component={LoginAdmin}
          fullBleed
        />

        <AdminRoute exact path="/admin" component={Admin} />

        <AdminRoute exact path="/admin/Adherentes" component={Adherentes} />

        <AdminRoute
          exact
          path="/admin/reserva-casa-docente"
          component={ReservaCasaDocenteAdmin}
        />

        <AdminRoute
          exact
          path="/admin/ListaAsistencia"
          component={ListaAsistencia}
        />

        <AdminRoute exact path="/admin/botones" component={HabilitarBotones} />

        <AdminRoute
          exact
          path="/admin/oficina-gestion/titularizacion/importar"
          component={TitularizacionImportPage}
        />

        <AdminRoute
          exact
          path="/admin/oficina-gestion/titularizacion/pendientes"
          component={TitularizacionPendientesPage}
        />

        <AdminRoute
          exact
          path="/admin/oficina-gestion/titularizacion"
          component={TitularizacionPage}
        />

        <AdminRoute
          exact
          path="/admin/oficina-gestion"
          component={OficinaGestionAdmin}
        />

        <AdminRoute exact path="/admin/enlaces" component={Enlaces} />

        <AdminRoute exact path="/admin/nuevo-enlace/" component={NuevoEnlace} />

        <AdminRoute
          exact
          path="/admin/nuevo-enlace/:id"
          component={NuevoEnlace}
        />

        <AdminRoute exact path="/admin/cuotas" component={CuotasAdmin} />

        <AdminRoute exact path="/admin/nueva-cuota/" component={NuevaCuota} />

        <AdminRoute
          exact
          path="/admin/nueva-cuota/:id"
          component={NuevaCuota}
        />

        <AdminRoute exact path="/admin/usuarios" component={Usuarios} />

        <AdminRoute
          exact
          path="/admin/nuevo-usuario"
          component={NuevoAfiliado}
        />

        <AdminRoute
          exact
          path="/admin/nuevo-usuario/:id"
          component={NuevoAfiliado}
        />

        <AdminRoute
          exact
          path="/admin/nuevos-afiliados"
          component={AfiliadosNuevos}
        />

        <AdminRoute
          exact
          path="/admin/AfiliadoActualizado"
          component={AfiliadoActualizado}
        />

        <AdminRoute
          exact
          path="/admin/AfiliadosDashboard"
          component={AfiliadosDashboard}
        />

        {/* Servicios Contratados */}
        <AdminRoute exact path="/admin/servicios" component={Servicios} />

        <AdminRoute
          exact
          path="/admin/gestion-delegados"
          component={GestionDelegadosAdmin}
        />

        <AdminRoute
          exact
          path="/admin/gestion-pagos"
          component={GestionPagosAdmin}
        />

        <AdminRoute
          exact
          path="/admin/gestion-cena"
          component={GestionCenaAdmin}
        />

        {/* Compatibilidad con QR ya impresos: antes apuntaban a esta URL
            administrativa. La validación nueva conserva el token, pero se
            resuelve fuera de AdminRoute para el personal de ingreso. */}
        <Route
          exact
          path="/admin/gestion-cena/validar/:token"
          component={ValidadorCena}
        />

        <AdminRoute
          exact
          path="/admin/pagos-adherentes"
          component={GestionPagosAdmin}
        />

        <AdminRoute exact path="/admin/cursos" component={Cursos} />

        {/* Gestión de Certificados SIDCA. Las escrituras se autorizan en el
            backend; esta ruta sólo controla el acceso a la pantalla. */}
        <AdminRoute
          exact
          path="/admin/certificados"
          component={CertificadosAdmin}
        />

        <AdminRoute exact path="/admin/nuevo-curso" component={NuevoCurso} />

        <AdminRoute
          exact
          path="/admin/nuevo-curso/:id"
          component={NuevoCurso}
        />

        <AdminRoute
          exact
          path="/admin/asesoramiento"
          component={Asesoramiento}
        />

        <AdminRoute
          exact
          path="/admin/nuevo-asesoramiento"
          component={NuevoAsesoramiento}
        />

        <AdminRoute
          exact
          path="/admin/nuevo-asesoramiento/:id"
          component={NuevoAsesoramiento}
        />

        <AdminRoute exact path="/admin/novedades" component={Novedades} />

        <AdminRoute
          exact
          path="/admin/nueva-novedad"
          component={NuevaNovedad}
        />

        <AdminRoute
          exact
          path="/admin/nueva-novedad/:id"
          component={NuevaNovedad}
        />

        <AdminRoute
          exact
          path="/admin/transacciones"
          component={Transacciones}
        />

        <AdminRoute
          exact
          path="/admin/nueva-transaccion"
          component={NuevaNovedad}
        />

        <AdminRoute
          exact
          path="/admin/transacciones/usuario/:id"
          component={TransaccionesUsuario}
        />

        <AdminRoute exact path="/admin/logout" component={LogoutAdmin} />

        {/* ===========================
            FALLBACK
        =========================== */}

        <Route component={NotFound} path="*" />
      </Switch>
    </BrowserRouter>
  );
};

export default AppRouter;
