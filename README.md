# REGANE · Registro de Ventana de Ingesta (PWA)

Aplicación web progresiva (**PWA Offline-First**) para ayudar a participantes del **Estudio REGANE** a registrar diariamente su ventana de ingesta, sueño, peso y observaciones, y facilitar el envío al formulario de Google Forms del estudio.

## Características principales

- **100% Offline y privada:** todos los registros se guardan exclusivamente en el dispositivo del usuario mediante IndexedDB (`Dexie.js`). La aplicación no almacena ni transmite datos a servidores propios.
- **Registro rápido en 1 toque:** pantalla **Hoy** con los 4 hitos diarios (*Despertar*, *Primera ingesta*, *Última ingesta*, *Dormir*), cálculo automático de ventana de ingesta, soporte de cruce de medianoche (`00:00–05:59`) y aviso anti-erratas AM/PM.
- **App Shortcuts en Android:** al mantener pulsado el icono de la PWA instalada (o arrastrar cada acceso directo al escritorio), puedes registrar en 1 toque *Despertar*, *1ª ingesta*, *Última ingesta* o *Dormir*.
- **Envío transparente a Google Forms:** cada participante pega en **Ajustes** el enlace del formulario facilitado por el equipo investigador; la app valida que estén todos los campos obligatorios y abre el formulario pre-rellenado usando la sesión de Google del propio móvil.
- **Historial con calendario mensual interactivo:** vista visual de días enviados, pendientes y faltantes, fecha y hora real de envío y acceso directo para completar días atrasados.
- **Estadísticas y copias de seguridad:** gráficas de ventana de ingesta y evolución de peso (`Chart.js`), resumen mensual automático, copia de seguridad en JSON con recordatorio periódico y exportación a CSV.

## Instalación en el móvil

1. Abre la URL HTTPS desplegada en tu navegador móvil.
2. **Android (Chrome):** menú `⋮` → **Instalar aplicación**.
3. **iPhone (Safari):** botón **Compartir** → **Añadir a pantalla de inicio**.
4. Entra en **Ajustes** y pega el enlace de tu formulario del Estudio REGANE.

## Desarrollo local

```bash
npm install
npm run dev
```

Tests:

```bash
npm test
```

Compilación de producción:

```bash
npm run build
```

## Licencia

Distribuido bajo licencia **Apache 2.0**. Consulta el archivo [LICENSE](./LICENSE) para más detalles.
