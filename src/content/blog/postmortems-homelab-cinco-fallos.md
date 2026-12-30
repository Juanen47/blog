---
title: "Cinco fallos reales del homelab y lo que aprendí de cada uno"
seoTitle: "Postmortems del homelab: cinco fallos reales y sus lecciones"
description: "Una copia que no se hizo, un DNS que rompía Discord, un CDN que borraba mi correo y dos falsas alarmas: cinco postmortems del homelab, con causa y lección."
pubDate: "2026-12-30"
tags: ["homelab", "postmortem", "monitorización", "backups", "dns", "seguridad"]
summary:
  - "Cinco incidencias reales del homelab entre octubre y diciembre de 2026, contadas como postmortems sin culpables."
  - "Tres las destapó la propia vigilancia; dos venían de capas que no controlo, como Cloudflare o la Microsoft Store."
  - "La lección que más se repite: comprobar en el entorno real (cron, producción, registros) y no en el que uso para probar."
  - "Al final hay una plantilla de postmortem en Markdown para copiarla."
---

En este blog suele salir lo que funciona. Este va de lo contrario: cinco veces que
algo falló en el homelab, cómo me enteré, por qué pasó y qué cambié para que no se repita.

Lo cuento con el formato de un **postmortem sin culpables** (*blameless postmortem*), el que
popularizó el [libro de SRE de Google](https://sre.google/sre-book/postmortem-culture/): no se busca
a quién señalar, sino qué hueco del sistema dejó pasar el fallo. En un homelab el único culpable
posible soy yo, así que el formato ayuda todavía más: obliga a escribir la causa técnica en lugar
de un «me despisté».

## Resumen

| Fecha | Qué falló | Cómo me enteré | Causa |
|---|---|---|---|
| 3 nov 2026 | La copia fuera de casa no se hizo | Aviso de la vigilancia externa | `cron` no encontraba un comando |
| 26 oct 2026 | Discord sin fotos de perfil | Lo vi al usarlo | Una lista de bloqueo del DNS |
| 24 oct 2026 | iCloud no iniciaba sesión en el PC nuevo | Lo vi al usarlo | Una actualización automática, no el homelab |
| 31 oct 2026 | El enlace de correo de la web no funcionaba | Revisando la web publicada | Una función del CDN chocaba con la CSP |
| 20 nov 2026 | Avisos de fallo al arrancar segwatch | Los propios avisos | Medir antes de que el destino estuviera listo |

## 1. La copia que no se hizo

**Síntoma.** La primera noche después de montar la [copia fuera de casa con restic y
Cloudflare R2](/blog/copia-fuera-de-casa-restic-r2/), la tarea de las 05:30 no terminó y por la
mañana tenía el aviso de [Healthchecks.io](https://healthchecks.io).

**Impacto.** Ninguna pérdida de datos: la copia diaria en el SSD externo seguía funcionando. Pero
durante un día la regla 3-2-1 volvió a ser 2-2-0.

**Causa.** El script llama a `pct`, la herramienta de Proxmox para los contenedores, que vive en
`/usr/sbin`. Cuando lo probé a mano funcionó porque mi sesión de root tiene un `PATH` completo.
`cron` no: arranca con un `PATH` mínimo (`/usr/bin:/bin`) y `pct` no aparecía.

**Arreglo.** Fijar el `PATH` completo en el fichero de `/etc/cron.d` y, por si acaso, también al
principio del script. Después lo relancé como lo haría `cron`, con el entorno vacío:

```bash
env -i /bin/sh -c '/usr/local/bin/homelab-offsite'
```

La copia automática de la noche siguiente salió bien a la primera.

**Lección.** Un script de `cron` no está probado hasta que se ha ejecutado con el entorno de
`cron`. Desde entonces todos los scripts del host fijan su `PATH` en la primera línea, y la
vigilancia externa (que avisa cuando *falta* el latido, no solo cuando llega un error) fue la que
lo cazó.

## 2. Discord sin fotos de perfil

**Síntoma.** Discord cargaba los mensajes, pero ni avatares ni imágenes.

**Impacto.** Solo molesto, y solo dentro de casa: fuera, con los datos del móvil, se veía bien.
Esa diferencia ya apuntaba al DNS.

**Causa.** En el *Query Log* de [AdGuard Home](/blog/adguard-home-dns/) el dominio de imágenes de
Discord aparecía bloqueado por una de las listas de publicidad y rastreadores. Las listas
comunitarias son muy útiles, pero de vez en cuando meten un dominio que sirve contenido legítimo.

**Arreglo.** Una regla de excepción solo para ese dominio, en lugar de desactivar la lista entera:

```text
@@||cdn.discordapp.com^
```

**Lección.** Ante algo raro dentro de casa, el *Query Log* es lo primero que miro: en dos minutos
dice si el DNS ha bloqueado algo y qué lista lo ha hecho. Y la excepción, cuanto más estrecha,
mejor.

## 3. El homelab no tenía la culpa

**Síntoma.** Al estrenar portátil, la app de iCloud para Windows no conseguía iniciar sesión.

**Impacto.** Sin fotos ni archivos de iCloud en el PC nuevo hasta dar con la causa.

**Causa.** Mi primera sospecha fue el homelab: DNS propio, bloqueo de rastreadores, cortafuegos…
Pero el *Query Log* no mostraba ningún bloqueo para los dominios de Apple. La causa estaba en otro
sitio: la Microsoft Store había **actualizado la app de iCloud sola** a mitad de la configuración, y
la app se quedó en un estado roto.

**Arreglo.** Restablecer la app desde PowerShell e iniciar sesión una sola vez:

```powershell
Get-AppxPackage *iCloud* | Reset-AppxPackage
```

Y desactivar las actualizaciones automáticas de la Store en ese equipo.

**Lección.** Tener un homelab hace que todo fallo de red parezca culpa suya. Antes de tocar nada,
descartar con datos: si el registro del DNS está limpio, el problema está en otra capa. Me ahorré
desmontar reglas que estaban bien.

## 4. El correo que desaparecía de la web

**Síntoma.** El botón de «Contactar» de [jelopez.link](https://jelopez.link) no abría el correo.
En el código fuente de la página publicada, la dirección se había convertido en
`[email protected]`.

**Impacto.** El enlace de contacto de un portafolio que busca trabajo, roto. De lo peor que podía
romperse.

**Causa.** La función *Email Obfuscation* de Cloudflare reescribe las direcciones del HTML para
esconderlas de los robots y las recompone en el navegador con un script propio. Pero la web tiene
una [política de seguridad de contenido](https://developer.mozilla.org/es/docs/Web/HTTP/CSP)
estricta, `default-src 'none'`, que no deja ejecutar ese script. Resultado: la dirección
escondida y nada que la recuperase.

**Arreglo.** Desactivar *Email Obfuscation* en la zona. Funciones como *Rocket Loader* o *Zaraz*
hacen lo mismo (inyectan scripts en el HTML), así que se quedan apagadas.

**Lección.** El HTML que sale del build no es el que recibe el visitante: un CDN puede cambiarlo
por el camino. Cada cambio de la web lo compruebo ahora en producción, no solo en local, y
cualquier función que reescriba páginas pasa antes por la CSP.

## 5. Las falsas alarmas al arrancar segwatch

**Síntoma.** [segwatch](/blog/segwatch-segmentacion-como-codigo/), mi herramienta para comprobar
la segmentación de red, mandaba avisos de fallo justo al arrancar, que desaparecían solos un
momento después.

**Impacto.** Ningún fallo real, pero cada falsa alarma resta confianza a la siguiente. Una
herramienta de vigilancia que grita sin motivo acaba silenciada.

**Causa.** Al arrancar todo a la vez, una sonda podía medir hacia otra que acababa de conectarse
y cuyo respondedor aún no estaba listo. El resultado de esa primera medida no decía nada de la
red, solo del orden de arranque.

**Arreglo.** Dos cambios publicados como versiones nuevas: un periodo de silencio de avisos al
arrancar el controlador, y descartar los resultados hacia una sonda que se ha conectado hace menos
de cinco segundos.

**Lección.** Lo mismo que me pasó con la [falsa alarma de memoria de
Zabbix](/blog/zabbix-monitorizacion-homelab/): un aviso tiene que significar que algo va mal de
verdad. Revisar cada aviso falso hasta entender por qué salta es parte de montar la vigilancia, no
un extra.

## Lo que tienen en común

- **La vigilancia que avisa de lo que falta** es la más valiosa. El fallo de la copia no dio ningún
  error visible: simplemente no llegó el latido.
- **Dos de los cinco venían de fuera** del homelab (Cloudflare y la Microsoft Store). Tener los
  registros a mano sirvió tanto para encontrar la causa como para descartar las mías.
- **«Funciona en mi máquina» también existe en casa.** El `PATH` de mi sesión frente al de `cron`,
  el HTML del build frente al de producción, el arranque escalonado frente al simultáneo.
- **Escribirlo cuesta diez minutos** y es lo que hace que la lección se quede. Este artículo es,
  literalmente, mis notas de cada incidencia ordenadas.

## Plantilla para tus postmortems

Es la que uso. Cabe en un fichero de texto junto a la documentación del homelab:

```markdown
## AAAA-MM-DD · Título corto de lo que falló

- Síntoma: qué se veía, dicho como lo diría un usuario.
- Impacto: qué dejó de funcionar, para quién y durante cuánto tiempo.
- Detección: cómo me enteré (aviso, usuario, por casualidad).
- Causa: la técnica, no «me despisté».
- Arreglo: qué cambié, con el comando o la regla exacta.
- Prevención: qué impide que se repita o hace que se detecte antes.
- Lección: una frase.
```

Si tienes un homelab y nunca has escrito uno, empieza por el último susto que te dio. Seguro que
hay una lección dentro.
