---
pubDate: "2026-12-23"
title: 'Tailscale: acceso remoto al homelab detrás de un CG-NAT'
tags: ["homelab", "tailscale", "wireguard", "vpn", "redes", "proxmox"]
description: "Al cambiar de operador la línea quedó tras un CG-NAT y WireGuard dejó de funcionar. Cómo lo resolví con Tailscale en un contenedor, sin abrir puertos."
series: "El homelab desde cero"
seriesOrder: 14
summary:
  - "Tras cambiar de operador, WireGuard dejó de recibir conexiones: la WAN del router estaba en 100.64.0.0/10, el rango del CG-NAT."
  - "Con CG-NAT abrir puertos no sirve; la salida es una IP pública de pago o una VPN que inicie la conexión desde dentro."
  - "Tailscale corre en un contenedor sin privilegios que solo anuncia la red de casa y hace de exit node, con DNS dividido y 2FA en la cuenta."
  - "Resultado: el router no tiene ningún puerto abierto y entro a todo desde el móvil como si estuviera en casa."
---

Hasta ahora entraba al homelab desde fuera con [WireGuard](/blog/wireguard-acceso-remoto/): un
puerto UDP abierto en el router y una app en el móvil y en el portátil. Funcionó sin problemas
durante meses, hasta que cambié la fibra de Movistar a Digi. Con la línea nueva todo iba bien en
casa, pero desde los datos del móvil la VPN no conectaba.

## El diagnóstico: CG-NAT

Lo primero fue descartar lo fácil. El contenedor de WireGuard estaba escuchando, el registro DNS
dinámico apuntaba a la IP nueva y la regla del router estaba bien. Para salir de dudas puse
`tcpdump` en el puente de red de Proxmox mientras intentaba conectar desde el móvil: **cero
paquetes**. El tráfico no llegaba ni al servidor.

La respuesta estaba en el menú de Internet del router: la dirección WAN empezaba por `100.65.`.
Ese rango, `100.64.0.0/10`, está reservado para el **CG-NAT** (NAT a nivel de operador): el router
no tiene una IP pública propia, sino que comparte una con otros clientes detrás de un NAT del
operador. Desde Internet nadie puede iniciar una conexión hacia casa, así que abrir puertos en el
router no sirve de nada.

Había dos salidas:

- **Pedir una IP pública al operador.** Digi la ofrece como un extra de pago. Con ella WireGuard
  vuelve a funcionar tal cual.
- **Una VPN que salga desde dentro.** Si es el servidor quien inicia la conexión hacia fuera, el
  CG-NAT deja de ser un problema. Es lo que hace Tailscale.

Elegí Tailscale: es gratis para uso personal, por debajo usa el mismo protocolo WireGuard y me
quita el único puerto que tenía abierto.

## Cómo funciona Tailscale

Cada equipo (el servidor, el móvil y el portátil) lleva un cliente que se conecta a un servidor
de coordinación de Tailscale. Ese servidor solo reparte las claves públicas y le dice a cada uno
cómo encontrar a los demás. El tráfico va cifrado de extremo a extremo entre mis dispositivos:
directo si los dos NAT lo permiten y, si no, a través de un relé de Tailscale, que tampoco puede
leerlo.

Dos funciones son las que lo convierten en un sustituto de la VPN de casa:

- **Subnet router.** Un equipo con Tailscale anuncia una red completa, la de casa, y los demás
  llegan a cualquier dispositivo de esa red aunque no tenga Tailscale instalado.
- **Exit node.** Ese mismo equipo puede hacer de salida a Internet: el móvil navega con la
  conexión de casa, cómodo en una WiFi pública.

## El diseño

- **Un contenedor solo para Tailscale.** Un Debian 13 sin privilegios con 512 MB de RAM, sin SSH
  y con el dispositivo `/dev/net/tun` pasado desde Proxmox. WireGuard, en cambio, lo he retirado:
  sin IP pública no servía, y guardo una copia final por si algún día la contrato.
- **Solo anuncia la red de casa.** Si en el futuro conecto el homelab con otra red, irá en otro
  contenedor y Tailscale no la anunciará. Así mis dispositivos personales nunca hacen de puente
  hacia redes que no son mías.
- **DNS dividido.** En la consola de Tailscale los nombres de mi dominio se resuelven con el
  AdGuard de casa. Los servicios internos funcionan desde fuera con los mismos nombres y el mismo
  HTTPS que en casa, y el resto del DNS no pasa por casa salvo que use el exit node.
- **Cuenta con segundo factor.** Quien entre en la cuenta de Tailscale llega a toda la red de casa,
  así que la protejo como cualquier otro acceso de administración.

La instalación es un script que se pega como root en Proxmox: crea el contenedor, instala
Tailscale desde su repositorio oficial, activa el reenvío de paquetes y arranca con estas
opciones:

```bash
tailscale up --hostname=casa \
  --advertise-routes=<red de casa> \
  --advertise-exit-node \
  --accept-dns=false
```

`--accept-dns=false` hace que el propio contenedor siga usando el AdGuard de casa y no el DNS de
Tailscale. El script termina con un enlace para iniciar sesión, y después quedan tres clics en la
consola: aprobar la ruta y el exit node, y desactivar la caducidad de la clave del servidor (por
defecto caduca a los 180 días y, si nadie la renueva, te quedas sin acceso cuando más lo
necesitas).

## Dos detalles que conviene saber

**El tráfico llega enmascarado.** El subnet router hace NAT: los servicios de casa ven llegar las
conexiones desde la IP del contenedor de Tailscale, no desde el móvil. Para mí es una ventaja,
porque el firewall de Proxmox, que solo admite la red de casa, lo acepta sin reglas nuevas. Pero
tiene una pega: tengo un acceso de mantenimiento por SSH cuyo certificado solo vale desde la IP de
mi PC. Si el PC está en casa con Tailscale activo y usa la ruta de la subred, sale con la IP del
contenedor y el SSH falla. En casa basta con desmarcar «Usar subredes de Tailscale».

**El router nuevo repartía DNS por IPv6.** No es de Tailscale, pero salió el mismo día: el router de
Digi anunciaba sus propios DNS por IPv6 y Windows los prefería, así que se saltaba AdGuard y los
nombres internos dejaban de resolver. Lo arreglé apagando DHCPv6 y los anuncios de router en la
LAN.

## Resultado

Desde los datos del móvil abro el panel, Nextcloud o Jellyfin como si estuviera en casa, y con el
exit node activado navego con la conexión de casa. El router no tiene ningún puerto abierto, y el
servidor solo inicia conexiones hacia fuera: la del latido, la de los avisos y ahora la de
Tailscale.

Los [esquemas del homelab](/blog/homelab-esquemas-red/) ya reflejan el cambio.
