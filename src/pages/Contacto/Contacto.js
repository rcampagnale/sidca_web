import React, { useCallback, useEffect, useState } from "react";
import styles from "./styles.module.css";
import "../../styles/institutional.css";
import { Button } from "primereact/button";
import { BsInstagram, BsMessenger } from "react-icons/bs";
import { listarContactosActivos } from "../../services/contactosService";

const redesSociales = [
  {
    label: "Messenger",
    href: "https://www.messenger.com/t/100021125296788",
    icon: <BsMessenger />,
    className: "messengerButton",
  },
  {
    label: "Instagram",
    href: "https://www.instagram.com/sidcagremio/?hl=es-la",
    icon: <BsInstagram />,
    className: "instagramButton",
  },
  {
    label: "Página Web",
    href: "https://www.sidcagremio.com.ar",
    icon: "pi pi-globe",
    className: "webButton",
  },
];

const convertirContactosWhatsapp = (contactos = []) =>
  contactos.map((contacto) => ({
    label: contacto.referencia,
    href: `https://wa.me/${contacto.numero}`,
  }));

const Contacto = () => {
  const [contactosWhatsapp, setContactosWhatsapp] = useState([]);
  const [cargandoContactos, setCargandoContactos] = useState(true);
  const [errorContactos, setErrorContactos] = useState(false);

  const cargarContactos = useCallback(async () => {
    setCargandoContactos(true);
    setErrorContactos(false);

    try {
      const contactosActivos = await listarContactosActivos();
      setContactosWhatsapp(convertirContactosWhatsapp(contactosActivos));
    } catch (error) {
      console.error("No se pudieron cargar los medios de contacto públicos:", error);
      setContactosWhatsapp([]);
      setErrorContactos(true);
    } finally {
      setCargandoContactos(false);
    }
  }, []);

  useEffect(() => {
    cargarContactos();
  }, [cargarContactos]);

  return (
    <main className={styles.mainSection}>
      <section className={styles.hero}>
        <span className={styles.badge}>Canales oficiales de atención</span>

        <h1 className={styles.title}>Contáctanos</h1>

        <p className={styles.lead}>
          Elegí el área correspondiente para comunicarte con SiDCa de manera
          rápida y directa.
        </p>
      </section>

      <section className={styles.contentFlex}>
        {/* Redes Sociales */}
        <article className={styles.panel}>
          <div className={styles.panelHeader}>
            <div className={styles.iconCircle}>
              <i className="pi pi-share-alt" />
            </div>

            <div>
              <h2 className={styles.subTitle}>Redes Sociales</h2>
              <p className={styles.sectionDescription}>
                Seguinos y accedé a las novedades institucionales.
              </p>
            </div>
          </div>

          <div className={styles.socialGrid}>
            {redesSociales.map((red) => (
              <a
                key={red.label}
                href={red.href}
                className={styles.socialLink}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Button
                  label={red.label}
                  icon={red.icon}
                  className={`${styles.socialButton} ${styles[red.className]}`}
                />
              </a>
            ))}
          </div>
        </article>

        {/* WhatsApp */}
        <article className={styles.panel}>
          <div className={styles.panelHeader}>
            <div className={`${styles.iconCircle} ${styles.whatsappCircle}`}>
              <i className="pi pi-phone" />
            </div>

            <div>
              <h2 className={styles.subTitle}>WhatsApp</h2>
              <p className={styles.sectionDescription}>
                Contactos por área para una atención más ordenada.
              </p>
            </div>
          </div>

          <div className={styles.whatsappGrid}>
            {cargandoContactos && (
              <div className={styles.contactosStatus} role="status" aria-live="polite">
                <i className="pi pi-spin pi-spinner" aria-hidden="true" />
                <span>Cargando contactos...</span>
              </div>
            )}

            {!cargandoContactos && errorContactos && (
              <div className={styles.contactosStatus} role="alert">
                <span>No pudimos cargar los medios de contacto. Intentá nuevamente.</span>
                <Button
                  label="Reintentar"
                  icon="pi pi-refresh"
                  className={styles.retryButton}
                  onClick={cargarContactos}
                />
              </div>
            )}

            {!cargandoContactos && !errorContactos && contactosWhatsapp.length === 0 && (
              <p className={styles.contactosStatus} role="status">
                No hay medios de contacto disponibles en este momento.
              </p>
            )}

            {!cargandoContactos &&
              !errorContactos &&
              contactosWhatsapp.map((contacto) => (
                <a
                  key={contacto.label}
                  className={styles.whatsappBtn}
                  href={contacto.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Button
                    icon="pi pi-whatsapp"
                    label={contacto.label}
                    className={styles.whatsappButton}
                  />
                </a>
              ))}
          </div>
        </article>
      </section>

      <section className={styles.addressCard}>
        <div className={styles.addressIcon}>
          <i className="pi pi-map-marker" />
        </div>

        <div className={styles.addressContent}>
          <h3>Sede Central</h3>
          <p>
            Ayacucho 227, 1° piso, San Fernando del Valle de Catamarca,
            Catamarca CP 4700
          </p>
        </div>

        <a
          className={styles.mapLink}
          href="https://www.google.com/maps/search/?api=1&query=Ayacucho+227+San+Fernando+del+Valle+de+Catamarca"
          target="_blank"
          rel="noopener noreferrer"
        >
          <Button
            label="Ver ubicación"
            icon="pi pi-map"
            className={styles.mapButton}
          />
        </a>
      </section>
    </main>
  );
};

export default Contacto;
