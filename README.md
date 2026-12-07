# Doragon

Proyecto unificado: junta las piezas comerciales de Kaname con el trabajo de micro apps (auditor de fletes) bajo una sola marca y una sola escalera de servicios. Creado el 13-11-2026.

Las carpetas de origen no se modificaron: `kaname-templates`, `kaname-brand`, `kaname-publico`, `kaname-bridge`, `kaname.html` y `micro-apps-pymes` siguen como estaban, salvo el plan de validación de `micro-apps-pymes`, que se corrigió (ver "Qué cambió").

## Por dónde empezar

| Archivo | Para qué |
|---|---|
| `inicio.html` | Página de entrada pública: dos puertas, escalera de 4 servicios, trabajo hecho |
| `landing.html` | Captación de negocios pequeños de Huancayo (del cuaderno al celular) |
| `micro-apps.html` | Captación de empresas que contratan transporte, con la demo incrustada |
| `portafolio.html` | Casos reales y las 5 herramientas |
| `index.html` | Índice interno de las 20 piezas |

Se abren con doble clic. Para verlas servidas, en Claude Code existe la configuración de vista previa `doragon` (puerto 8766).

## La escalera

1. Diagnóstico exprés: S/ 150, descontable.
2. Negocio Digital: S/ 900 a 1,800.
3. Micro apps: S/ 400 a 900 para un flujo de una MYPE; S/ 2,500 a 5,000 para una herramienta de operación; auditoría piloto de fletes a S/ 1,500.
4. Mejora continua: S/ 2,000 a 7,000.

Todos los precios son referenciales. Los de micro apps de operación y del piloto de fletes salen de un estudio de escritorio con base débil y están por validar con clientes (`validacion/`).

## Estructura

```
inicio.html, landing.html, micro-apps.html, portafolio.html, portfolio-en.html
doragon-kit.html          Kit de 3 vistas para el celular
tarifario.html, propuesta.html, propuesta-mype.html, contrato.html
diagnostico-express.html, guion-llamada-contables.html, mapa-prospectos.html
cotizador.html            Cotizador y manual de marca (antes Documents/kaname.html)
demo-*.html               Cuatro demos de venta
auditor-fletes/           Micro app: facturas de flete contra tarifario, despachos y detracción
validador-consolidados/   Micro app: filas ocultas, duplicados entre quincenas y totales
cobranzas-vencidas/       Micro app: antigüedad de cartera y prioridad de cobro
liquidador-viajes/        Micro app: margen por viaje y qué facturar con IGV y detracción
costeo-ordenes/           Micro app: costo real contra estándar por orden de producción
validacion/               Estudio de mercado, plan de 10 entrevistas y dos listas de prospectos
doragon.css               Estilos de los documentos imprimibles
```

## Las micro apps

Las cinco carpetas siguen la misma plantilla y cada una funciona sola: `index.html`, `estilos.css`, `js/lectura.js`, `js/<dominio>.js`, `js/exportar.js`, `js/datos-ejemplo.js`, `js/app.js`, `tests/`, `vendor/xlsx.full.min.js` y README propio. Todas corren en el navegador sin enviar datos, se prueban con `npm test` dentro de la carpeta y cargan datos ficticios con `?demo=1`.

`parsearNumero`, `normalizarTexto` y el lector de Excel están **copiados** en cada carpeta a propósito, para que una app se pueda entregar como zip sin depender de las demás. Si se corrige uno, hay que replicarlo en los demás.

## Qué cambió respecto de los originales

- **Nombre:** Kaname pasa a Doragon en todos los archivos copiados. El signo 要 y el relato del abanico se quitaron porque describían a Kaname.
- **Tarifario:** la "automatización por flujo" se llama ahora micro app, y se añadieron la micro app de operación y la auditoría piloto de fletes.
- **Landing MYPE:** la fila "automatización adicional" se llama micro app y hay un enlace a la página de micro apps.
- **Portafolio:** el auditor de fletes es la herramienta T5. Los enlaces de "servicios" apuntan a `inicio.html`.
- **Página de micro apps:** ya no dice que no hay antecedentes; cita el caso real de facturación logística del portafolio.
- **Impuestos:** los precios de micro apps decían "+ IGV" y mencionaban detracción. Se alinearon con el tarifario: Recibo por Honorarios Electrónico, sin IGV. El plan de validación se corrigió igual.
- **Correo:** `correo@kaname.pe` se quitó de las páginas públicas. El portafolio en inglés ahora contacta por WhatsApp.

## Pendientes que requieren tu decisión

1. **Logo.** Los documentos conservan la brújula de Kaname. No se diseñó un logo de Doragon.
2. **Relato de marca.** La sección "Significado" del manual de marca (`cotizador.html`) quedó marcada como pendiente.
3. **Marca en INDECOPI.** En `kaname-brand` hay archivos de un trámite para Kaname. Si avanzó, Doragon necesita el suyo.
4. **Correo y dominio.** No hay correo de Doragon en ninguna página.
5. **RUC y vigencia** en el tarifario siguen como campos por llenar, igual que en el original.
6. **Régimen tributario de las micro apps.** Confirmar con contador si entregar una herramienta sigue siendo renta de cuarta categoría o exige factura.
7. **Tratamiento:** la landing y el portafolio tutean; la página de micro apps trata de usted, pensando en jefes de logística. Unifícalo si prefieres una sola voz.

## Lo que no se actualizó

- **PDF:** la carpeta `pdf` de Kaname no se copió; hay que volver a exportarlos desde las páginas nuevas.
- **`doragon-kit.html`:** solo se renombró. No incluye las micro apps ni la escalera nueva.
- **Códigos de documento** `KAN-DOC-001` y `KAN-DOC-002` se mantienen porque nombran los Word del modelo de negocio, que no se tocaron.
- **Documentos Word** del modelo de negocio y `kaname-tramites-plan.md` siguen con el nombre anterior.
- **`kaname-publico`** (lo publicado) no se regeneró.
- **Artifact publicado** del portafolio de micro apps: sigue siendo la versión suelta, no este sitio completo.

## Verificación hecha

- Las 12 páginas principales cargan y no contienen la palabra "Kaname".
- No hay enlaces internos rotos (los dos que reporta el explorador de procesos son cadenas internas de su código, iguales en el original).
- El auditor de fletes pasa sus 42 pruebas en la nueva ubicación y la demo muestra S/ 7,310.00 con los datos ficticios.
- `inicio.html` no se desborda a 375 px ni a 1280 px.
- No se revisaron visualmente una por una las plantillas imprimibles ni el cotizador.
