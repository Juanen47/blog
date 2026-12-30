---
pubDate: "2026-12-11"
title: 'Zabbix en el homelab: agentes, Proxmox por API y una falsa alarma de memoria'
seoTitle: "Zabbix en el homelab: agentes, Proxmox por API y Telegram"
tags: ["homelab", "zabbix", "monitorización", "proxmox", "lxc", "telegram"]
description: "Zabbix 7.0 LTS en el homelab: alta automática de agentes, Proxmox vigilado por API, dashboard propio, avisos a Telegram y una falsa alarma de memoria."
series: "El homelab desde cero"
seriesOrder: 13
summary:
  - "Zabbix 7.0 LTS en un contenedor propio, accesible solo desde casa o por VPN."
  - "Los agentes se dan de alta solos y Proxmox se vigila por su API, todo configurado por API para que sea reproducible."
  - "Seis contenedores marcaban 97 % de memoria sin estarlo: en un LXC el agente mezcla la memoria del contenedor con la del host."
  - "Lo arreglé con una plantilla mínima que calcula la memoria real desde /proc/meminfo del contenedor."
---

Hasta ahora el homelab se vigilaba con [Uptime Kuma](/blog/uptime-kuma-telegram/) (¿responde
o no responde?), con [el panel propio](/blog/panel-homelab-propio/) y con un latido hacia
fuera que avisa si se cae la luz o la fibra. Funciona, pero no es lo que me voy a encontrar en
una empresa. Allí lo habitual es **Zabbix**, así que lo he montado para aprender a manejarlo con
datos reales y no con una demo.

## Qué versión y dónde

- **Zabbix 7.0 LTS.** La 8.0 LTS salió hace un mes, pero casi todas las instalaciones en
  producción siguen en la 7.0, que tiene soporte hasta 2029. Prefiero practicar con lo que voy
  a ver.
- **Un contenedor LXC nuevo** en Proxmox, con Debian 13, 2 vCPU, 2 GB de RAM y 16 GB de disco.
  Lleva el servidor de Zabbix, PostgreSQL y Nginx. En reposo usa menos de 300 MB de memoria
  para sus procesos.
- **Solo dentro de casa o por la VPN**, con su propio nombre y certificado detrás del proxy
  inverso, igual que el resto de paneles. Nada publicado en Internet.

Todo se instala con un script que se pega en el host: crea el contenedor, instala los paquetes
del repositorio oficial y deja el frontend configurado sin pasar por el asistente. El resto
(grupos, plantillas, acciones, dashboard y avisos) lo configura por la **API de Zabbix**. Así
puedo rehacerlo desde cero en unos minutos y lo tengo documentado.

## Dar de alta los servidores sin tocar la interfaz

En lugar de crear cada host a mano he usado el **autorregistro**:

1. Cada contenedor lleva el agente clásico de Zabbix, que ocupa unos 5 MB de RAM. El host de
   Proxmox lleva el agent2.
2. Los agentes funcionan en **modo activo**: son ellos los que se conectan al servidor, así que
   no hay que abrir ningún puerto en los contenedores ni en el cortafuegos del host.
3. Todos se presentan con el mismo metadato, `homelab`.
4. Una acción de autorregistro ve ese metadato y da de alta el host en el grupo *Homelab* con la
   plantilla de Linux.

Resultado: añadir un contenedor nuevo a la monitorización es instalar el paquete y esperar un
minuto.

## Proxmox vigilado por su API

Zabbix trae una plantilla, *Proxmox VE by HTTP*, que lee la API de Proxmox. Le he creado un
usuario propio con un token de **solo lectura**, y el certificado del nodo se verifica con la CA
de Proxmox en vez de desactivar la comprobación TLS.

La ventaja es que ve **todos los contenedores aunque no tengan agente**: CPU, memoria, disco y
estado de cada uno. Es lo que alimenta el panal de hexágonos del dashboard.

## La falsa alarma: seis contenedores al 97 % de memoria

Nada más dar de alta los agentes aparecieron seis problemas de memoria alta. Casualmente, en
los seis contenedores más pequeños. Dentro de cada uno, `free` decía otra cosa: entre el 7 % y
el 30 % de uso.

La explicación es una trampa conocida de los contenedores LXC. Para calcular *Memory
utilization*, el agente mezcla dos fuentes:

- la **memoria disponible**, que lee de `/proc/meminfo` y en un LXC es la del contenedor;
- la **memoria total**, que pide al kernel con `sysinfo()` y que es la del host entero (16 GB).

Un contenedor de 512 MB con 450 MB libres sale así al 97 % de uso. Los contenedores grandes se
libraban por poco, y por eso solo saltaba en los pequeños.

La solución ha sido una plantilla propia muy pequeña:

- dos ítems que leen `MemTotal` y `MemAvailable` del `/proc/meminfo` del contenedor;
- un ítem calculado, **Memoria real %**, con su propio trigger (90 % durante 5 minutos, ajustable
  con una macro);
- el trigger original desactivado en los contenedores y activo en el host, donde el cálculo sí
  es correcto.

Es el tipo de cosa que solo aparece con datos reales: la plantilla de fábrica no está mal, pero
no está pensada para contenedores.

## El dashboard

He hecho uno propio, *Homelab*, que es la página de inicio al entrar:

- disponibilidad de los agentes y problemas por gravedad;
- un **panal** con la CPU y el estado de cada contenedor según Proxmox, con el nombre en cada
  hexágono (sacado del nombre del ítem con una expresión regular);
- una tabla con CPU, memoria real, disco y tiempo encendido de cada servidor con agente;
- los problemas abiertos y gráficas de CPU, espera de disco y red del host.

## Avisos por Telegram

Zabbix trae un tipo de medio para Telegram. Uso el mismo bot que tenía Uptime Kuma, con plantillas
en español para cuando aparece un problema, cuando se resuelve y cuando alguien lo comenta. Solo
llegan los de gravedad media o superior, para no acostumbrarme a ignorarlos.

## Lo que me llevo

- **Activo mejor que pasivo** en una red pequeña: menos puertos abiertos y el alta es automática.
- **Las plantillas de fábrica son un punto de partida.** Hay que revisar cada trigger que salta
  y preguntarse si el dato es real antes de subir un umbral.
- **Configurar por API** lleva un poco más al principio, pero deja todo reproducible y
  documentado.

## Adiós a Uptime Kuma

Con Zabbix en marcha, Uptime Kuma se había quedado con un solo monitor, el del panel, y el panel
leía su estado para pintar una tarjeta. Mantener un contenedor para eso no tenía sentido, así que
lo he retirado:

- El chequeo del panel es ahora un **escenario web** de Zabbix contra su `/healthz`, más un ítem
  que cuenta cuántas de sus fuentes (Proxmox, DNS, VPN…) no responden y avisa si dura diez minutos.
- La tarjeta del panel lee la **API de Zabbix** con un usuario de solo lectura y su propio token:
  problemas abiertos por gravedad y servidores que han dejado de mandar datos.
- El contenedor se fue con una copia final protegida, como antes Homarr.

Lo siguiente: dar de alta los equipos que no admiten agente (el router y el punto de acceso),
con ping y SNMP donde se pueda, y probar los escenarios web para vigilar los servicios desde
fuera de sus contenedores.
